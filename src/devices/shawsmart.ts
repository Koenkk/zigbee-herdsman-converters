import * as exposes from "../lib/exposes";
import * as tuya from "../lib/tuya";
import type {DefinitionWithExtend} from "../lib/types";

const e = exposes.presets;

export const definitions: DefinitionWithExtend[] = [
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE284_m6lwazh9"]),
        model: "ShawSmart_TS0601",
        vendor: "ShawSmart",
        description: "Tubular roller blind motor",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [tuya.exposes.coverPosition(), e.battery()],
        meta: {
            tuyaDatapoints: [
                [1, "state", tuya.valueConverter.coverAction],
                [2, "position", tuya.valueConverter.coverPositionInverted],
                [3, "position", tuya.valueConverter.coverPositionInverted],
                [13, "battery", tuya.valueConverter.raw],
            ],
        },
    },
];
