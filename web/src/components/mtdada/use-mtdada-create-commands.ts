import { resolveAddNodeMenuCommands, type AddNodeMenuContext } from "@/lib/mtdada/tool-registry";

import type { MtdadaCreateCommand } from "./mtdada-create-menu";

export function useMtdadaCreateCommands(context: AddNodeMenuContext, runCommand?: (command: () => void) => void): MtdadaCreateCommand[] {
    return resolveAddNodeMenuCommands(context).map((command) => ({
        id: command.id,
        label: command.label,
        icon: command.icon,
        badge: command.badge,
        section: command.section,
        onClick: () => {
            const run = () => command.run(context);
            if (runCommand) runCommand(run);
            else run();
        },
    }));
}
