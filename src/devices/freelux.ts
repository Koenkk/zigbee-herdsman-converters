import * as m from "../lib/modernExtend";
import type {DefinitionWithExtend} from "../lib/types";

export const definitions: DefinitionWithExtend[] = [
    {
        fingerprint: [
            {modelID: "Smart Dimmer", manufacturerName: "Freelux"},
            {modelID: "Smart Dimmer\u0000\u0000", manufacturerName: "Freelux"},
        ],
        model: "FRX104",
        vendor: "Freelux",
        description: "Zigbee smart plug dimmer",
        // Device reports lightingColorCtrl (XY) but has no color support, and ignores moveToLevelWithOnOff.
        extend: [m.light({effect: false, moveToLevelWithOnOffDisable: true, powerOnBehavior: true})],
    },
];
