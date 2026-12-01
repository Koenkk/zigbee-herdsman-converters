import * as m from "../lib/modernExtend";
import type {DefinitionWithExtend} from "../lib/types";

export const definitions: DefinitionWithExtend[] = [
    {
        zigbeeModel: ["Alurix-Lamp-01"],
        fingerprint: [{modelID: "Alurix-Lamp-01", manufacturerName: "Alurix"}],
        model: "Smart Lamp Kit",
        vendor: "Alurix",
        description: "50 mm RGBW ring lamp",
        ota: true,
        extend: [m.light({colorTemp: {range: [153, 333]}, color: {modes: ["xy", "hs"]}}), m.identify(), m.temperature()],
    },
];
