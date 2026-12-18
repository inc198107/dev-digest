import type { CiExportedVersion, CiPostAs, CiPreviewFile, CiTriggerEvent } from '@devdigest/shared';
import { CI_ACTION_PINS, CI_WORKFLOW_PATH, CI_WORKFLOW_TEMPLATE_VERSION } from '../constants.js';
import { gitBlobSha, runnerDigest, sha256Hex } from './hashing.js';
import { serializeManifest } from './manifest.js';
import { slugify, uniqueSkillSlugs } from './slug.js';
import type { CiAgentConfig, CiSkillForExport, RunnerBundle } from './types.js';
import { generateWorkflow } from './workflow.js';

/**
 * Builds the files of an export (domain ring, pure; AC-17, AC-21 to AC-24, AC-47).
 */

/** Kind of an exported file. */
export type ExportFileKind = CiPreviewFile['kind'];

/** One file of the export. */
export interface ExportFile {
  path: string;
  kind: ExportFileKind;
  bytes: Uint8Array;
  /** Text contents; null for runner files. */
  contents: string | null;
  /** True only for the workflow. */
  editable: boolean;
  sizeBytes: number;
  sha256: string;
  blobSha: string;
}

/** Options that shape the generated workflow. */
export interface ExportOptions {
  postAs: CiPostAs;
  triggers: readonly CiTriggerEvent[];
}

/** Input of {@link buildExportFiles}. */
export interface BuildExportInput {
  agent: CiAgentConfig;
  skills: readonly CiSkillForExport[];
  runner: RunnerBundle;
  options: ExportOptions;
  /** The user-edited workflow; replaces the generated text in the file list. */
  workflowOverride?: string;
}

/** Result of {@link buildExportFiles}. */
export interface ExportBundle {
  files: ExportFile[];
  manifestPath: string;
  agentSlug: string;
  /** The generated workflow, before any override. */
  generatedWorkflow: string;
  /** Null when the runner is not available. */
  runnerDigest: string | null;
}

/** Directory of the exported manifests. */
const AGENTS_DIR = '.devdigest/agents';

/** Directory of the exported skills. */
const SKILLS_DIR = '.devdigest/skills';

/** Directory of the exported runner. */
const RUNNER_DIR = '.devdigest/runner';

/** Path of the exported memory file. */
const MEMORY_PATH = '.devdigest/memory.jsonl';

/**
 * Builds one exported file.
 *
 * @param path Repository path.
 * @param kind File kind.
 * @param bytes File bytes.
 * @param text Text contents, null for runner files.
 * @param editable Whether the user may edit the file.
 * @returns The file with its hashes.
 */
function makeFile(path: string, kind: ExportFileKind, bytes: Uint8Array, text: string | null, editable: boolean): ExportFile {
  return { path, kind, bytes, contents: text, editable, sizeBytes: bytes.byteLength, sha256: sha256Hex(bytes), blobSha: gitBlobSha(bytes) };
}

/**
 * Builds the export files in the order of AC-17: manifest, skills in link order, memory, runner
 * files by path, workflow.
 *
 * @param input Agent, skills, runner, options and an optional edited workflow.
 * @returns The files with their metadata.
 */
export function buildExportFiles(input: BuildExportInput): ExportBundle {
  const encoder = new TextEncoder();
  const textFile = (path: string, kind: ExportFileKind, text: string, editable = false): ExportFile =>
    makeFile(path, kind, encoder.encode(text), text, editable);

  const agentSlug = slugify(input.agent.name, 'agent');
  const skillSlugs = uniqueSkillSlugs(input.skills.map((s) => s.name));
  const manifestPath = `${AGENTS_DIR}/${agentSlug}.yaml`;
  const manifest = serializeManifest(
    input.agent,
    input.skills.map((s, i) => ({ slug: skillSlugs[i] ?? '', version: s.version })),
  );
  const generatedWorkflow = generateWorkflow({
    agentSlug,
    postAs: input.options.postAs,
    triggers: input.options.triggers,
    templateVersion: CI_WORKFLOW_TEMPLATE_VERSION,
    pins: CI_ACTION_PINS,
  });

  const files: ExportFile[] = [textFile(manifestPath, 'manifest', manifest)];
  input.skills.forEach((skill, i) => {
    files.push(textFile(`${SKILLS_DIR}/${skillSlugs[i] ?? ''}.md`, 'skill', skill.text));
  });
  files.push(textFile(MEMORY_PATH, 'memory', ''));

  let digest: string | null = null;
  if (input.runner.available) {
    const runnerFiles = [...input.runner.files].sort((a, b) =>
      Buffer.compare(Buffer.from(a.path, 'utf8'), Buffer.from(b.path, 'utf8')),
    );
    for (const file of runnerFiles) {
      files.push(makeFile(`${RUNNER_DIR}/${file.path}`, 'runner', file.bytes, null, false));
    }
    digest = runnerDigest(runnerFiles);
  }
  files.push(textFile(CI_WORKFLOW_PATH, 'workflow', input.workflowOverride ?? generatedWorkflow, true));

  return { files, manifestPath, agentSlug, generatedWorkflow, runnerDigest: digest };
}

/**
 * Maps an export file to the preview contract.
 *
 * @param file The export file.
 * @returns The preview file.
 */
export function toPreviewFile(file: ExportFile): CiPreviewFile {
  return {
    path: file.path,
    kind: file.kind,
    contents: file.contents,
    editable: file.editable,
    size_bytes: file.sizeBytes,
    sha256: file.sha256,
  };
}

/**
 * Builds the exported version record stored with an installation (AC-47).
 *
 * @param bundle The built export.
 * @param meta Export time (ISO), agent version and the options used.
 * @returns The exported version.
 */
export function toExportedVersion(
  bundle: ExportBundle,
  meta: { exportedAt: string; agentVersion: number; options: ExportOptions },
): CiExportedVersion {
  return {
    exported_at: meta.exportedAt,
    agent_version: meta.agentVersion,
    workflow_version: CI_WORKFLOW_TEMPLATE_VERSION,
    post_as: meta.options.postAs,
    triggers: [...meta.options.triggers],
    runner_digest: bundle.runnerDigest,
    generated_workflow_blob_sha: gitBlobSha(new TextEncoder().encode(bundle.generatedWorkflow)),
    manifest_path: bundle.manifestPath,
    files: bundle.files.map((f) => ({ path: f.path, blob_sha: f.blobSha })),
  };
}
