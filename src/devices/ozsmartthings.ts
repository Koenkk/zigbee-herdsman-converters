import * as tuya from "../lib/tuya";
import {presets as e} from "../lib/exposes";
import type {DefinitionWithExtend} from "../lib/types";

export const definitions: DefinitionWithExtend[] = [
    {
        fingerprint: tuya.fingerprint("TS0505B", [
            "_TZ3210_mcm6m1ma",
            "_TZ3210_klsm24op",
            "_TZ3210_pdqu9pot",
        ]),
        model: "DL41-03-10-R-ZB",
        vendor: "Oz Smart Things",
        description: "Oz Smart RGBW Zigbee downlight 10w",
        extend: [
            tuya.modernExtend.tuyaLight({
                colorTemp: {range: [153, 500]},
                color: true,
            }),
        ],
    },
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE284_kgidynmc"]),
        model: "TS0601_5_gang",
        vendor: "Oz Smart Things",
        description: "OzNexis Zigbee 5 Gang Light Switch",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e.switch().withEndpoint("l1"),
            e.switch().withEndpoint("l2"),
            e.switch().withEndpoint("l3"),
            e.switch().withEndpoint("l4"),
            e.switch().withEndpoint("l5"),
        ],
        endpoint: () => ({
            l1: 1,
            l2: 1,
            l3: 1,
            l4: 1,
            l5: 1,
        }),
        meta: {
            multiEndpoint: true,
            tuyaDatapoints: [
                [1, "state_l1", tuya.valueConverter.onOff],
                [2, "state_l2", tuya.valueConverter.onOff],
                [3, "state_l3", tuya.valueConverter.onOff],
                [4, "state_l4", tuya.valueConverter.onOff],
                [5, "state_l5", tuya.valueConverter.onOff],
            ],
        },
    },
];
