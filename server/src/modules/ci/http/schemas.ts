/**
 * Response schemas of the CI routes (http ring). Every one is a shared contract, so the route
 * serialization, the client types and the docs share one definition.
 */
export {
  AgentCiState,
  CiExport,
  CiExportInput,
  CiExportPreview,
  CiRefreshInput,
  CiRefreshResult,
  CiRepoCheck,
  CiRepoCheckQuery,
  CiRunsPage,
  CiRunsQuery,
} from '@devdigest/shared';
