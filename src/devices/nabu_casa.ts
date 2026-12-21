import * as m from "../lib/modernExtend";
import type {DefinitionWithExtend} from "../lib/types";

export const definitions: DefinitionWithExtend[] = [
    {
        zigbeeModel: ["ZBT-2 (router)"],
        model: "ZBT-2",
        vendor: "Nabu Casa",
        description: "Home Assistant Connect ZBT-2 with router firmware",
        extend: [
            m.identify(),
            // Firmware has no TriggerEffect or MoveHue command
            m.light({colorTemp: {range: [153, 625]}, color: true, effect: false, levelConfig: {features: ["current_level_startup"]}}),
        ],
    },
];
