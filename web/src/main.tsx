import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import { reportStartupLoadFailure } from "@/lib/chunk-recovery";
import { bootstrapAppearance } from "@/services/appearance-bootstrap";

void bootstrapAppearance().catch(() => undefined);
void import("./application").catch(reportStartupLoadFailure);
