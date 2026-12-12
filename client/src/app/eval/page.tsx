import { EvalOverview } from "./_components/EvalOverview";

/**
 * Route: /eval (eval overview). Thin entry: the view, its rows, styles and helpers
 * are colocated under `_components/EvalOverview`.
 * @returns The overview view.
 */
export default function EvalPage() {
  return <EvalOverview />;
}
