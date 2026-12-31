/**
 * dsh-egm: bundles the upstream Apache-2.0 Elephant-Goldfish Model (EGM)
 * skills, canonical reviewer personas, and document standards for DeepSeek
 * Harness (dsh).
 *
 * Registers the 7 upstream skills through `ctx.skills.registerProvider` using
 * each skill's own YAML frontmatter (`disable-model-invocation: true`), which
 * exposes them as `/egm-*` slash commands with zero idle system-prompt cost
 * and injects the adapted skill content only when invoked by the user.
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { isAbsolute, join, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** Cordis plugin identity. */
export const name = "dsh-egm";
/** Registry service required by this provider. */
export const inject = ["skills"];
/** Same priority rank as dsh's built-in bundled skill providers (`@deepseek-ai/dsh-skill`). */
export const BUNDLED_SKILL_RANK = 600;
/** Default maximum number of parallel Goldfish subagents per wave. */
export const DEFAULT_MAX_PARALLEL_REVIEWERS = 4;
/** Canonical upstream EGM skill directories bundled under `assets/skills/`. */
export const SKILL_NAMES = Object.freeze([
	"egm-bootstrap",
	"egm-brainstorm",
	"egm-draft",
	"egm-drift-report",
	"egm-resolve",
	"egm-review",
	"egm-review-loop"
]);

function parseBoolean(value) {
	if (value === undefined) return undefined;
	const lower = String(value).trim().toLowerCase();
	if (lower === "true" || lower === "yes" || lower === "on" || lower === "1") return true;
	if (lower === "false" || lower === "no" || lower === "off" || lower === "0") return false;
	return undefined;
}

function unquoteScalar(raw) {
	const trimmed = raw.trim();
	if (trimmed.length >= 2) {
		const quote = trimmed[0];
		if ((quote === "\"" || quote === "'") && trimmed[trimmed.length - 1] === quote) {
			return trimmed.slice(1, -1);
		}
	}
	return trimmed;
}

/**
 * Minimal, zero-dependency YAML frontmatter parser covering the top-level scalar
 * keys used by EGM SKILL.md files (including folded `>` / `>-` and literal `|`
 * / `|-` multiline block scalars).
 *
 * @param {string} raw - full SKILL.md text
 * @param {string} filePath - path used in error messages
 */
export function parseFrontmatter(raw, filePath) {
	const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(raw);
	if (match?.[1] === undefined) {
		throw new Error(`dsh-egm: ${filePath} has no YAML frontmatter`);
	}
	const lines = match[1].split(/\r?\n/u);
	const fields = {};
	for (let i = 0; i < lines.length; i += 1) {
		const line = lines[i];
		if (line.trim() === "" || line.trimStart().startsWith("#")) continue;
		const kv = /^([A-Za-z0-9_-]+):(.*)$/u.exec(line);
		if (!kv) continue;
		const key = kv[1];
		const rest = kv[2].trim();
		if (/^[>|][+-]?$/u.test(rest)) {
			const folded = rest.startsWith(">");
			const blockLines = [];
			let baseIndent = -1;
			while (i + 1 < lines.length) {
				const next = lines[i + 1];
				if (next.trim() === "") {
					blockLines.push("");
					i += 1;
					continue;
				}
				const indent = next.length - next.trimStart().length;
				if (indent === 0) break;
				if (baseIndent === -1) baseIndent = indent;
				blockLines.push(next.slice(Math.min(indent, baseIndent)));
				i += 1;
			}
			while (blockLines.length > 0 && blockLines[blockLines.length - 1] === "") {
				blockLines.pop();
			}
			if (folded) {
				const paragraphs = [];
				let current = [];
				for (const bl of blockLines) {
					if (bl === "") {
						if (current.length > 0) {
							paragraphs.push(current.join(" "));
							current = [];
						}
					} else {
						current.push(bl.trim());
					}
				}
				if (current.length > 0) paragraphs.push(current.join(" "));
				fields[key] = paragraphs.join("\n").trim();
			} else {
				fields[key] = blockLines.join("\n").trim();
			}
		} else {
			fields[key] = unquoteScalar(rest);
		}
	}

	const description = typeof fields.description === "string" ? fields.description.trim() : "";
	if (description.length === 0) {
		throw new Error(`dsh-egm: ${filePath} has no description in YAML frontmatter`);
	}
	const disableModelInvocation = parseBoolean(fields["disable-model-invocation"]);
	const userInvocable = parseBoolean(fields["user-invocable"]);
	return {
		description,
		modelInvocable: disableModelInvocation !== true,
		userInvocable: userInvocable !== false,
		content: raw.slice(match[0].length).trim()
	};
}

function toPosix(path) {
	return path.split(sep).join("/");
}

function resolveMaxParallelReviewers(value) {
	if (value === undefined) return DEFAULT_MAX_PARALLEL_REVIEWERS;
	if (!Number.isInteger(value) || value < 1) {
		throw new Error(`dsh-egm: maxParallelReviewers must be a positive integer (got ${String(value)})`);
	}
	return value;
}

/**
 * Build the DeepSeek Harness runtime adaptation block prepended to upstream
 * EGM SKILL.md bodies when loaded via `get()`.
 *
 * @param {string} assetRoot - absolute path to the plugin's `assets/` directory
 * @param {string} skillDir - absolute path to the loaded skill directory
 * @param {{ maxParallelReviewers?: number }} [options]
 */
export function buildDshAdapter(assetRoot, skillDir, options = {}) {
	const root = toPosix(assetRoot);
	const skill = toPosix(skillDir);
	const maxParallel = resolveMaxParallelReviewers(options.maxParallelReviewers);
	const hasReferences = existsSync(join(skillDir, "references"));
	const pathLines = [
		`  - Personas (\`agents/<file>.md\`): \`${root}/agents/<file>.md\``,
		`  - Standards & execution rules (\`resources/...\`): \`${root}/resources/...\``
	];
	if (hasReferences) {
		pathLines.push(`  - This skill's references (\`references/...\`): \`${skill}/references/...\``);
	}
	return [
		"## DeepSeek Harness (dsh) runtime notes",
		"",
		"- **Ignore other harness setup links:** skip `docs/codex.md` and `${CLAUDE_PLUGIN_ROOT}/docs/claude.md`.",
		"- **Bundled EGM paths (use these exact absolute paths; never substitute workspace files):**",
		...pathLines,
		"- **Delegation (Goldfish isolation):** use `dsh`'s built-in `subagent` tool for every Goldfish reviewer — **never** `subagent_fork`, so each Goldfish starts with a fresh, history-free context. Pass a descriptive `name` matching the persona (e.g. `egm-zoom-out`). Instruct each subagent to read its persona file under `" + root + "/agents/` first, read any designated standard under `" + root + "/resources/document_standards/`, and remain **strictly read-only** (do not edit files, commit, or run destructive commands). When waiting for running subagents, end your turn (or use `wait_agent` if appropriate) to receive automatic completion notices rather than sleeping or polling.",
		`- **Concurrency:** cap each parallel Goldfish wave to at most **${maxParallel} subagents per wave** to avoid rate-limit or slot contention; run larger reviewer sets across multiple waves.`,
		"- **Synthesizer:** spawn a fresh `subagent` with `" + root + "/agents/synthesizer.md`, or synthesize directly in the parent Elephant context after all Goldfish subagents complete.",
		"- **Slash commands:** in `dsh`, invoke these skills without the `/egm:` prefix: `/egm-brainstorm`, `/egm-draft`, `/egm-review`, `/egm-review-loop`, `/egm-resolve`, `/egm-bootstrap`, `/egm-drift-report`.",
		"- **Approval gates:** for multiple-choice questions and section/stage approval checkpoints, ask clearly in plain text (or use `dsh`'s question tool if available) and wait for explicit user approval before continuing."
	].join("\n");
}

function persistentReadFailure(error) {
	const code = error instanceof Error && "code" in error ? error.code : undefined;
	return code === "ENOENT" || code === "ENOTDIR";
}

/**
 * Register the `dsh-egm` skill provider exposing all bundled EGM skills.
 *
 * @param {object} ctx - Cordis context providing `skills` (and optional `logger`)
 * @param {{ assetRoot?: string, maxParallelReviewers?: number, modelInvocable?: boolean }} [config]
 */
export function apply(ctx, config = {}) {
	const assetRoot = config?.assetRoot ?? fileURLToPath(new URL("../assets", import.meta.url));
	if (!isAbsolute(assetRoot)) {
		throw new Error("dsh-egm: assetRoot must be an absolute directory");
	}
	const maxParallelReviewers = resolveMaxParallelReviewers(config?.maxParallelReviewers);
	const forceModelInvocable = config?.modelInvocable === true;
	const reportedFailures = new Map();

	function failed(skillName, error, persistent) {
		const failure = String(error);
		if (reportedFailures.get(skillName) !== failure) {
			reportedFailures.set(skillName, failure);
			ctx.logger?.warn?.(`dsh-egm: skill "${skillName}" is unavailable: ${failure}`);
		}
		return { kind: "failed", error, persistent };
	}

	async function readSkill(skillName, signal) {
		const filePath = join(assetRoot, "skills", skillName, "SKILL.md");
		let raw;
		try {
			raw = await readFile(filePath, { encoding: "utf8", signal });
		} catch (error) {
			if (signal?.aborted === true) throw error;
			return failed(skillName, error, persistentReadFailure(error));
		}
		let parsed;
		try {
			parsed = parseFrontmatter(raw, filePath);
		} catch (error) {
			return failed(skillName, error, true);
		}
		reportedFailures.delete(skillName);
		return { kind: "loaded", ...parsed };
	}

	ctx.skills.registerProvider((control) => ({
		name: "dsh-egm",
		async list(options = {}) {
			const reads = await Promise.all(
				SKILL_NAMES.map(async (skillName) => ({
					skillName,
					read: await readSkill(skillName, options.signal)
				}))
			);
			const candidates = [];
			for (const { skillName, read } of reads) {
				if (read.kind === "failed") continue;
				const skillDir = join(assetRoot, "skills", skillName);
				candidates.push({
					name: skillName,
					description: read.description,
					invocation: {
						modelInvocable: forceModelInvocable ? true : read.modelInvocable,
						userInvocable: read.userInvocable
					},
					provider: "dsh-egm",
					source: "bundled",
					rank: BUNDLED_SKILL_RANK,
					resourceBase: {
						kind: "directory",
						path: toPosix(skillDir)
					},
					locator: join(skillDir, "SKILL.md")
				});
			}
			return {
				candidates,
				complete: reads.every(({ read }) => read.kind === "loaded" || read.persistent)
			};
		},
		async get(candidate, options = {}) {
			const { rank: _rank, locator: _locator, ...summary } = candidate;
			const read = await readSkill(candidate.name, options.signal);
			if (read.kind === "failed") {
				if (!read.persistent) throw read.error;
				control.invalidate();
				return undefined;
			}
			const skillDir = join(assetRoot, "skills", candidate.name);
			const adapter = buildDshAdapter(assetRoot, skillDir, { maxParallelReviewers });
			const content = `${adapter}\n\n${read.content}`;
			return {
				...summary,
				content
			};
		}
	}));
}
