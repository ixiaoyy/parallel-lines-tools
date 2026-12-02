// @vitest-environment happy-dom
import { expect, it } from "vite-plus/test";
import { sampleResumeData } from "@reactive-resume/schema/resume/sample";
import { buildDocx } from "./index";
it("embeds an authorized photo only when the resume shows it", async () => {
 const data=structuredClone(sampleResumeData);
 const photo={type:"png" as const,data:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWfQAAAAASUVORK5CYII=","base64"),width:1,height:1};
 const entries=async()=>Buffer.from(await (await buildDocx(data,undefined,{photo})).arrayBuffer()).toString("latin1");
 data.picture.hidden=false;
 expect(await entries()).toMatch(/word\/media\/[^/]+\.png/);
 data.picture.hidden=true;
 expect(await entries()).not.toMatch(/word\/media\/[^/]+\.png/);
});
