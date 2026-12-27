// 按页面区域拆分的文案目录：每个区域在 messages/areas/<区域>/ 下维护六种语言，
// 合并到同名顶级命名空间（例如 t("create.home.title")），区域之间互不覆盖。
import { catalog as create } from "./messages/areas/create";
import { catalog as library } from "./messages/areas/library";
import { catalog as account } from "./messages/areas/account";
import { catalog as mtdadaPage } from "./messages/areas/mtdadaPage";
import { catalog as mtdadaA } from "./messages/areas/mtdadaA";
import { catalog as mtdadaB } from "./messages/areas/mtdadaB";
import { catalog as mtdadaC } from "./messages/areas/mtdadaC";
import { catalog as drama } from "./messages/areas/drama";
import { catalog as ecommerce } from "./messages/areas/ecommerce";

export const AREA_CATALOGS = {
    create,
    library,
    account,
    mtdadaPage,
    mtdadaA,
    mtdadaB,
    mtdadaC,
    drama,
    ecommerce,
};
