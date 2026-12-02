/**
 * The «יצירה» tab of the «כלי AI» drawer (wave 8 generate). BUILDER W3 owns this file and the tab's mount in AiTools.tsx /
 * aiTools.recheck.ts (a FIFTH tab 'create', placed first, its count shown as the services ready rather than tools, and the default-tab
 * rule special-cased — verify C10; the four processing tabs and their ai-tab / ai-tabpanel ids stay as they are). Renders nothing until
 * built. What W3 builds: generate-w3.md (prompt box dir="auto", kind chips image / image-edit, service / model / size / count selects from
 * GET /api/v1/generate, the estimate line with the price read date and the stale line, the sent line from the estimate's attachments,
 * «יצירה עכשיו» (Ctrl+Enter), the job row with «ביטול» (Esc focuses it), the refusal quoted after «השירות סירב:», the candidates listbox
 * (arrows, Enter = «בחירה», L = «לספרייה בלבד»), «לא נבדק בעין», «האפשרויות נשמרות 7 ימים»).
 */
import type { ReactElement } from 'react';
import { GENERATE_UI_BUILT } from './GenerateConnectionCard.tsx';

export function CreatePanel(): ReactElement | null {
  if (!GENERATE_UI_BUILT) return null;
  return null;
}
