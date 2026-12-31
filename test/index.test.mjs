import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
	BUNDLED_SKILL_RANK,
	DEFAULT_MAX_PARALLEL_REVIEWERS,
	SKILL_NAMES,
	apply,
	parseFrontmatter
} from "../lib/index.js";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const ASSETS = join(REPO_ROOT, "assets");

function makeHarness(config) {
	let factory;
	let invalidated = 0;
	const warnings = [];
	const ctx = {
		logger: { warn: (msg) => warnings.push(msg) },
		skills: {
			registerProvider(create) {
				factory = create;
			}
		}
	};
	apply(ctx, config);
	assert.equal(typeof factory, "function", "registerProvider should receive a factory");
	const provider = factory({
		invalidate() {
			invalidated += 1;
		}
	});
	return { provider, warnings, getInvalidated: () => invalidated };
}

test("parseFrontmatter handles folded multiline description and booleans", () => {
	const raw = [
		"---",
		"name: egm-test",
		"license: Apache-2.0",
		"disable-model-invocation: true",
		"description: >-",
		"  First line of",
		"  the description.",
		"---",
		"",
		"# Body",
		"Hello."
	].join("\n");
	const parsed = parseFrontmatter(raw, "test.md");
	assert.equal(parsed.description, "First line of the description.");
	assert.equal(parsed.modelInvocable, false);
	assert.equal(parsed.userInvocable, true);
	assert.equal(parsed.content, "# Body\nHello.");
});

test("lists all 7 upstream EGM skills as user-invocable slash commands only", async () => {
	const { provider, warnings } = makeHarness();
	assert.equal(provider.name, "dsh-egm");

	const result = await provider.list();
	assert.equal(result.complete, true);
	assert.deepEqual(warnings, []);
	assert.deepEqual(
		result.candidates.map((c) => c.name).sort(),
		[...SKILL_NAMES].sort()
	);

	for (const candidate of result.candidates) {
		assert.equal(candidate.provider, "dsh-egm");
		assert.equal(candidate.source, "bundled");
		assert.equal(candidate.rank, BUNDLED_SKILL_RANK);
		assert.equal(candidate.rank, 600);
		assert.equal(candidate.invocation.modelInvocable, false, `${candidate.name} should not be modelInvocable`);
		assert.equal(candidate.invocation.userInvocable, true, `${candidate.name} should be userInvocable`);
		assert.ok(candidate.description.length > 0, `${candidate.name} needs a description`);
		assert.ok(!/^[>|][+-]?$/u.test(candidate.description), `${candidate.name} description should be parsed`);
		assert.ok(!candidate.description.includes("\n"), `${candidate.name} description should be single-line`);
		assert.equal(candidate.resourceBase.kind, "directory");
		assert.ok(existsSync(candidate.resourceBase.path), `${candidate.resourceBase.path} should exist`);
	}
});

test("get() prepends dsh runtime notes with valid absolute paths and preserves body", async () => {
	const { provider } = makeHarness();
	const { candidates } = await provider.list();
	const expectedAgentsDir = join(ASSETS, "agents");
	const expectedResourcesDir = join(ASSETS, "resources");

	for (const candidate of candidates) {
		const loaded = await provider.get(candidate);
		assert.ok(loaded, `get() returned undefined for ${candidate.name}`);
		assert.equal("rank" in loaded, false);
		assert.equal("locator" in loaded, false);
		assert.ok(loaded.content.includes("## DeepSeek Harness (dsh) runtime notes"));
		assert.ok(loaded.content.includes(expectedAgentsDir));
		assert.ok(loaded.content.includes(expectedResourcesDir));
		assert.ok(loaded.content.includes("subagent_fork"));
		assert.ok(loaded.content.includes(`${DEFAULT_MAX_PARALLEL_REVIEWERS} subagents per wave`));
		assert.ok(loaded.content.includes("# "), `${candidate.name} body should contain upstream markdown heading`);

		const hasRefs = existsSync(join(ASSETS, "skills", candidate.name, "references"));
		assert.equal(loaded.content.includes("This skill's references"), hasRefs);
	}
});

test("supports config.maxParallelReviewers and config.modelInvocable", async () => {
	const { provider } = makeHarness({ maxParallelReviewers: 2, modelInvocable: true });
	const { candidates } = await provider.list();
	assert.equal(candidates.length, 7);
	for (const candidate of candidates) {
		assert.equal(candidate.invocation.modelInvocable, true);
		assert.equal(candidate.invocation.userInvocable, true);
	}
	const loaded = await provider.get(candidates[0]);
	assert.ok(loaded.content.includes("2 subagents per wave"));
	assert.throws(() => makeHarness({ maxParallelReviewers: 0 }), /positive integer/);
	assert.throws(() => makeHarness({ maxParallelReviewers: 1.5 }), /positive integer/);
});

test("bundles all 10 canonical agents, 5 document standards, execution instructions, and NOTICE", () => {
	const agents = readdirSync(join(ASSETS, "agents")).filter((f) => f.endsWith(".md")).sort();
	assert.equal(agents.length, 10, `expected 10 agent files, got ${agents.length}: ${agents.join(", ")}`);

	const standards = readdirSync(join(ASSETS, "resources", "document_standards"))
		.filter((f) => f.endsWith(".md"))
		.sort();
	assert.equal(
		standards.length,
		5,
		`expected 5 document standards, got ${standards.length}: ${standards.join(", ")}`
	);
	assert.ok(existsSync(join(ASSETS, "resources", "execution_instructions.md")));
	assert.ok(existsSync(join(ASSETS, "LICENSE")));
	assert.ok(existsSync(join(ASSETS, "UPSTREAM")));
	assert.ok(existsSync(join(REPO_ROOT, "NOTICE")));
});

test("package manifest and cordis patch use scoped @yanzhang65535/dsh-egm name", () => {
	const pkg = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8"));
	const patch = readFileSync(join(REPO_ROOT, "cordis.patch.yml"), "utf8");
	assert.equal(pkg.name, "@yanzhang65535/dsh-egm");
	assert.equal(pkg.publishConfig?.access, "public");
	assert.ok(patch.includes("'@yanzhang65535/dsh-egm'"));
});

test("public files contain no hardcoded local home paths", () => {
	const files = ["lib/index.js", "README.md", "package.json", "NOTICE", "scripts/sync-upstream.sh"];
	const homePathRe = new RegExp("(?:^|[^A-Za-z0-9_])/(?:Users|home)/[A-Za-z0-9_.-]+");
	for (const rel of files) {
		const text = readFileSync(join(REPO_ROOT, rel), "utf8");
		assert.equal(
			homePathRe.test(text),
			false,
			`${rel} must not contain hardcoded local home paths`
		);
	}
});
