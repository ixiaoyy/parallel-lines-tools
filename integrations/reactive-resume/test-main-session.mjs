import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { stripTypeScriptTypes } from "node:module";
import { SourceTextModule, SyntheticModule } from "node:vm";

const root = process.argv[2];
if (!root) throw new Error("Pass the patched Reactive Resume source directory");
const main = await import(pathToFileURL(resolve(root, "packages/auth/src/resume-main-session.ts")));
const records = new Map(), profiles = new Map(), revoked = new Set();
const exp = Math.floor(Date.now() / 1000) + 600;
let unavailable = false, reads = 0;
const bridge = async (url, init) => {
	assert.equal(init.redirect, "error");
	assert.equal(init.cache, "no-store");
	assert.ok(init.signal instanceof AbortSignal);
	if (url === main.mainIssuer + "/me") return Response.json(profiles.get(init.headers.authorization));
	assert.equal(url, main.mainIssuer + "/main-session-state");
	assert.equal(init.headers.authorization, "Basic " + Buffer.from(main.resumeClient + ":fixture-only").toString("base64"));
	if (unavailable) return Response.json({}, { status: 503 });
	const { subject, binding_id } = JSON.parse(init.body);
	return Response.json(revoked.has(binding_id) ? { active: false } :
		{ active: true, sub: subject, binding_id, unified_browser: true, auth_expires_at: exp });
};
const write = async v => records.set(v.identifier, v);
const check = sid => main.mainSessionLive(sid, async key => records.get(key) ?? null, "fixture-only", bridge);
const login = async (sid, sub, letter, claims = {}) => {
	profiles.set("Bearer " + sid, { iss: main.mainIssuer, aud: main.resumeClient, sub, email: sub + "@example.test",
		email_verified: true, pl_binding: letter.repeat(43), pl_auth_exp: exp, pl_unified_browser: true, ...claims });
	return main.withinMainCallback(async () => {
		const user = await main.mainUserInfo({ accessToken: sid, idToken: "fixture-id" }, bridge);
		await Promise.resolve();
		await main.saveMainBinding({ id: sid, expiresAt: new Date(exp * 1000) }, write);
		return user;
	});
};

// 只替换身份库、权威服务和用户表；运行补丁中的实际 RPC 认证与原生会话守门函数。
const auth = { api: { getSession: async ({ headers }) => {
	assert.ok(!headers.has("x-api-key") && !headers.has("authorization"));
	const sid = headers.get("cookie")?.slice(4);
	return sid ? { session: { id: sid }, user: { id: sid === "b" ? "B" : "A" } } : null;
} } };
const builder = { route() { return this; }, use() { return this; } };
const env = { PINGX_RESUME_BASE_PATH: "/resume", APP_URL: "https://tools.example.test" };
const packages = {
	"@orpc/server": { ORPCError: class extends Error { constructor(code) { super(code); this.code = code; } },
		os: { $context: () => builder } },
	"drizzle-orm": { eq: (_, id) => id }, "@reactive-resume/db/schema": { user: { id: "id" } },
	"@reactive-resume/db/client": { db: { select: () => ({ from: () => ({ where: id => ({
		limit: async () => { reads++; return [{ id }]; },
	}) }) }) } },
	"@reactive-resume/auth/config": { auth, resumeSessionLive: check, MainSessionUnavailable: main.MainSessionUnavailable,
		withinMainCallback: main.withinMainCallback, verifyOAuthToken() { throw Error("Unexpected bearer"); }, setAccountLinkHook() {} },
	"@reactive-resume/env/server": { env }, "@reactive-resume/auth/trusted-origins": { getTrustedOrigins: () => [env.APP_URL] },
	"./features/ai/destination": { withAiDestination() {}, withWebDestination() {} },
	"node:net": await import("node:net"), "better-auth/api": { APIError: Error },
	"@reactive-resume/api/features/storage": { migrateUserStorage() {} },
	"@reactive-resume/utils/auth-intent": { isSessionIntentPath() {} }, "@reactive-resume/utils/locale": { supportedLocales: [] },
	"@reactive-resume/utils/rate-limit": { TRUSTED_IP_HEADERS: [] }, "@reactive-resume/utils/url-security.node": { isAllowedOAuthRedirectUri() {} },
};
async function load(path) {
	const mod = new SourceTextModule(stripTypeScriptTypes(await readFile(resolve(root, path), "utf8")));
	await mod.link(id => {
		const exports = packages[id];
		if (!exports) throw Error("Unexpected dependency " + id);
		return new SyntheticModule(Object.keys(exports), function() {
			for (const [key, value] of Object.entries(exports)) this.setExport(key, value);
		});
	});
	await mod.evaluate();
	return mod.namespace;
}
const { resolveAuthenticationFromRequestHeaders: rpc } = await load("packages/api/src/context.ts");
const { checkResumeAuth: native } = await load("apps/server/src/http/auth.ts");
const headers = sid => new Headers({ cookie: "sid=" + sid });
const req = (sid, path = "get-session", method = "GET") =>
	new Request(env.APP_URL + "/api/auth/" + path, { method, headers: headers(sid) });

test("concurrent callbacks bind by session, not by user; revoked session cannot read again", async () => {
	const users = await Promise.all([login("a1", "A", "x"), login("a2", "A", "y"), login("b", "B", "z")]);
	assert.deepEqual(users.map(v => v.id), ["A", "A", "B"]);
	assert.equal((await rpc(headers("a1"))).user.id, "A");
	assert.equal(await native(req("a1")), null);
	revoked.add("x".repeat(43));
	const before = reads;
	assert.equal(await rpc(headers("a1")), null);
	assert.equal(reads, before);
	const gone = await native(req("a1"));
	assert.equal(gone.status, 200);
	assert.equal(await gone.json(), null);
	assert.equal(gone.headers.get("cache-control"), "no-store");
	assert.equal((await native(req("a1", "oauth"))).status, 401);
	assert.equal(await native(req("a1", "sign-out", "POST")), null);
	assert.equal((await rpc(headers("a2"))).user.id, "A");
	assert.equal((await rpc(headers("b"))).user.id, "B");
});
test("unbound sessions and untrusted claims cannot become an authenticated resume identity", async () => {
	for (const claims of [{ aud: "wrong" }, { iss: "https://other.example" }, { pl_auth_exp: 0 },
		{ pl_unified_browser: false }, { pl_binding: "" }, { email_verified: false }]) {
		assert.equal(await login("reject", "C", "q", claims), null);
		assert.equal(await rpc(headers("reject")), null);
	}
	for (const h of [{ authorization: "Bearer fixture" }, { "x-api-key": "fixture" }])
		assert.equal(await rpc(new Headers(h)), null);
	assert.equal(await main.mainUserInfo({ accessToken: "a2", idToken: "fixture" }, bridge), null);
});
test("authority failure closes both entrances without simulating logout or removing a valid binding", async () => {
	unavailable = true;
	try {
		await assert.rejects(rpc(headers("a2")), { code: "SERVICE_UNAVAILABLE" });
		assert.equal((await native(req("a2"))).status, 503);
	} finally { unavailable = false; }
	assert.equal((await rpc(headers("a2"))).user.id, "A");
});

test("two RPC items share only the current request's check", async () => {
	const observations = [];
	Object.assign(packages, {
		"@orpc/server/fetch": { RPCHandler: class {
			async handle(_, { context }) {
				observations.push(await Promise.all([context.resolveBatchAuthentication(), context.resolveBatchAuthentication()]));
				return { response: new Response() };
			}
		} },
		"@orpc/server/plugins": { BatchHandlerPlugin: class {}, RequestHeadersPlugin: class {}, StrictGetMethodPlugin: class {} },
		"@reactive-resume/api/routers": { default: {} }, "@reactive-resume/api/context": { resolveAuthenticationFromRequestHeaders: rpc },
		"../http/error-log": { describeError() {}, platformRequestId() {} },
		"../http/headers": { mergeResponseHeaders: response => response },
		"./account-header": { readAccountBinding() {} }, "./locale": { getRequestLocale: () => "zh" },
	});
	packages["@orpc/server"].onError = () => {};
	const { handleRpc } = await load("apps/server/src/rpc/handler.ts");
	const before = reads;
	await handleRpc(req("b"), "fixture");
	assert.deepEqual(observations[0].map(a => a.user.id), ["B", "B"]);
	assert.equal(reads, before + 1);
	revoked.add("z".repeat(43));
	await handleRpc(req("b"), "fixture");
	assert.deepEqual(observations[1], [null, null]);
});
