# kimi-code-win7 — 稳定的动词入口。所有实现都在 tools/，这里只有一份。
# 需要网络的动作（sync/bump）走 http(s)_proxy；本机代理示例：make sync PROXY=http://127.0.0.1:7890
SHELL := /bin/sh
NODE  := node
CLI   := $(NODE) tools/cli.mjs
PROXY ?=
REF   ?=
# Network steps honour a proxy when one is given: `make sync PROXY=http://127.0.0.1:7890`.
# Exported globally: per-target `export VAR = value` lines are rejected by this GNU make, and
# the recipe that follows them is then read as an orphan (recipe commences before first target).
ifneq ($(PROXY),)
export https_proxy = $(PROXY)
export http_proxy = $(PROXY)
export HTTPS_PROXY = $(PROXY)
export HTTP_PROXY = $(PROXY)
endif

.DEFAULT_GOAL := help

help:
	@echo "make doctor          检查构建主机缺什么"
	@echo "make sync            按 upstream.json 抓取上游到 .cache/（离线可跳过）"
	@echo "make work            生成一次性工作树 work/ = pin + overlay + series"
	@echo "make check           补丁契约 + overlay 规则 + series 可用 + 清单未变"
	@echo "make patch-lint      只检查补丁元数据契约"
	@echo "make patch-verify    对当前 pin 做三态验证（exact/3way/conflict）"
	@echo "make reroll          用 work/ 的提交回写 patches/"
	@echo "make bump-next       把 pin 试到最新上游 tag（默认不落地）"
	@echo "make bump REF=<tag>  对指定 tag 试补丁；加 APPLY=1 才移动 pin 并 reroll"
	@echo "make audit           商业面 / Win7 面清单，与 baseline 对比"
	@echo "make kit             编译内置 Win7 兼容层到 compat/out/"
	@echo "make build-dist      跑 config/build.json 的 dist 配方"
	@echo "make gate            用 YY.Depends.Analyzer 检查产物是否 Win7-clean"
	@echo "make package-check   读打包后的 app.asar，断言「装进去的就是我们要发的」"
	@echo "make package-install-check 跑一次真正的安装，再断言装出来的东西"
	@echo "make vendor          下载并校验第三方构建工件（sha256）"
	@echo "make ucrt            从 KB2999226 msu 提取 x64 UCRT DLL 到 vendor/ucrt-x64（不写 System32）"
	@echo "make git-adapt       适配 modules/git-for-windows-win7 的 Git 并跑导入/依赖图门禁"
	@echo "make git-package     编译独立 Git Win7 NSIS 安装包到 dist/git/"
	@echo "make git-bump-pin GIT_TAG=<tag>  更新 Git for Windows pin"
	@echo "make clean           删除所有生成物（不动 upstream.json/patches/overlay）"

doctor:
	$(CLI) doctor

sync:
	$(CLI) upstream sync

work: sync
	$(CLI) work prepare

clean-work:
	rm -rf work .cache/verify-work

patch-lint:
	$(CLI) patch lint

patch-verify:
	$(CLI) patch verify --fetch=false

check:
	$(CLI) check

reroll:
	$(CLI) patch reroll

overlay-check:
	$(CLI) overlay check

stub-check:
	$(CLI) edition check-stubs

bundle-check:
	$(CLI) edition check-bundle

bump:
	$(CLI) upstream bump --ref "$(REF)" $(if $(filter 1,$(APPLY)),--apply)

bump-next:
	$(CLI) upstream bump --next $(if $(filter 1,$(APPLY)),--apply)

audit:
	$(CLI) audit --edition
	$(CLI) audit --win7

audit-baseline:
	$(CLI) audit --edition --update-baseline
	$(CLI) audit --win7 --update-baseline

kit:
	$(CLI) kit build

kit-smoke:
	$(CLI) kit smoke

ucrt:
	$(CLI) vendor ucrt

git-adapt:
	$(CLI) git adapt

git-package:
	$(CLI) git package

git-bump-pin:
	$(CLI) git bump-pin --tag "$(GIT_TAG)"

build-install:
	$(CLI) build install

build-app:
	$(CLI) build app

typecheck:
	$(CLI) build typecheck

build-dist:
	$(CLI) build dist

package-install-check:
	$(CLI) package install-check

package-manifest:
	$(CLI) package manifest write

package-manifest-diff:
	$(CLI) package manifest compare

package-check:
	$(CLI) package check --dir work/apps/desktop/dist-app/win-unpacked

gate:
	$(CLI) win7 depends

win7-hostprobe:
	$(CLI) win7 hostprobe $(if $(STEP),run --step $(STEP),all)

win7-imports:
	$(CLI) win7 imports

win7-symbols:
	$(CLI) win7 symbols

windows-bash-deps:
	$(CLI) windows-bash deps --modules $(MODULES)

windows-bash-floor:
	$(CLI) windows-bash floor

win7-graph:
	$(CLI) win7 graph --root $(DIR) --entry $(ENTRY)

win7-relink:
	$(CLI) win7 relink --dir $(DIR)

win7-shimimports:
	$(CLI) win7 shimimports --dir $(DIR)

win7-runcheck:
	$(CLI) win7 runcheck --dir $(DIR)

vendor:
	$(CLI) vendor fetch

lockfile-save:
	$(CLI) lockfile --save

lockfile-use:
	$(CLI) lockfile --use

release-upload:
	$(CLI) release upload --version $(VERSION)

release-notes:
	$(CLI) release prepare $(if $(VERSION),--version $(VERSION))

release-prune:
	$(CLI) release prune --mode $(or $(MODE),tracks) $(if $(KEEP),--keep $(KEEP)) $(if $(DRY_RUN),--dry-run)

test:
	$(NODE) --test "tests/**/*.test.mjs"

clean:
	rm -rf work dist .cache/verify-work compat/out

.PHONY: help doctor package-check package-manifest package-manifest-diff package-install-check sync clean-work patch-lint patch-verify check reroll overlay-check stub-check bundle-check bump bump-next audit audit-baseline kit kit-smoke build-install build-app typecheck build-dist gate win7-hostprobe win7-imports win7-symbols win7-graph win7-relink vendor lockfile-save lockfile-use release-notes test clean win7-shimimports win7-runcheck release-upload ucrt git-adapt git-package git-bump-pin
