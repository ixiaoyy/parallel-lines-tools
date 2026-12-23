#!/usr/bin/env bash
set -euo pipefail
# 自动发布和手动候选共用上游提交、补丁顺序及镜像核验；不在生产重新编译。
WORK="$PWD/integrations/reactive-resume"
UPSTREAM_REVISION=eaef632040c2544bd78cbec96ae604972d5cbb03
if [[ "${1:-}" != manual ]]; then
  test "$(git rev-parse HEAD)" = "$REV"
  git init -q upstream
  timeout 180 git -C upstream fetch --depth=1 https://github.com/reactive-resume/reactive-resume.git "$UPSTREAM_REVISION"
  git -C upstream checkout -q --detach FETCH_HEAD
fi
(
  cd upstream
  test "$(git rev-parse HEAD)" = "$UPSTREAM_REVISION"
  for patch in private-tool word-photo import-privacy model-context-privacy toolbox-base main-session-browser tool-entry reviewed-copy managed-model main-cookie-session wallet-review image-build dashboard-assets local-import-mode page-analytics; do
    echo "Applying $patch"
    git apply "$WORK/$patch.patch"
  done
  if [[ "${1:-}" == manual ]]; then
    node --experimental-vm-modules "$WORK/test-private-tool.mjs" "$PWD"
    node "$WORK/test-word-photo-loader.mjs" "$PWD/apps/web/src/features/resume/export/use-resume-export.ts"
    node --experimental-vm-modules "$WORK/test-main-cookie-session.mjs" "$PWD"
    node --experimental-vm-modules "$WORK/test-wallet-review.mjs" "$PWD"
    node --experimental-vm-modules "$WORK/test-main-session-browser.mjs" "$PWD"
    node --experimental-vm-modules "$WORK/test-tool-entry.mjs" "$PWD"
    node "$WORK/test-reviewed-copy.mjs" "$PWD"
  fi
)
docker buildx build --platform linux/amd64 --load --progress=plain \
  --build-arg "APP_REVISION=$REV" \
  --build-arg "VITE_UMAMI_ANALYTICS_ENABLED=${VITE_UMAMI_ANALYTICS_ENABLED:-false}" \
  --label "space.pingxingxian.toolbox.revision=$REV" \
  --label "org.opencontainers.image.revision=$UPSTREAM_REVISION" \
  --label "space.pingxingxian.component.revision=$REV" --tag "$IMAGE" upstream
test "$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$IMAGE")" = linux/amd64
# 只读检查最终镜像里的真实文件，不启动简历服务，不使用数据库或 OIDC 凭据。
docker run --rm -i --network none --read-only --user node --entrypoint node "$IMAGE" \
  --input-type=module - "$REV" < "$WORK/check-image.mjs"
