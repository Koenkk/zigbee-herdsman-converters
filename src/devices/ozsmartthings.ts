import * as exposes from "../lib/exposes";
import * as tuya from "../lib/tuya";
import {createTuyaLedColorSupport} from "../lib/tuyaLedColor";
import type {DefinitionWithExtend, Tuya} from "../lib/types";

const e = exposes.presets;
const ea = exposes.access;

const COLOUR_DP = 107;

function makeSwitchDefinition(model: string, manufacturerName: string, gangCount: number): DefinitionWithExtend {
    const ledSupport = createTuyaLedColorSupport({datapoint: COLOUR_DP, gangCount});
    const endpoints = Array.from({length: gangCount}, (_, index) => `l${index + 1}`);
    const datapoints: Tuya.MetaTuyaDataPoints = [];

    for (const [index, endpoint] of endpoints.entries()) {
        datapoints.push([index + 1, `state_${endpoint}`, tuya.valueConverter.onOff]);
    }
    datapoints.push([16, "backlight_switch", tuya.valueConverter.onOff]);

    return {
        fingerprint: tuya.fingerprint("TS0601", [manufacturerName]),
        model,
        vendor: "Oz Smart Things",
        description: `${gangCount} gang light switch`,
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        fromZigbee: [ledSupport.fromZigbee],
        toZigbee: [ledSupport.toZigbee],
        exposes: [
            ...endpoints.map((endpoint) => tuya.exposes.switch().withEndpoint(endpoint)),
            e.binary("backlight_switch", ea.STATE_SET, "ON", "OFF").withDescription("Turns the backlight on or off"),
            ...ledSupport.exposes,
        ],
        endpoint: () => Object.fromEntries(endpoints.map((endpoint) => [endpoint, 1])),
        meta: {
            multiEndpoint: true,
            tuyaDatapoints: datapoints,
        },
    };
}

export const definitions: DefinitionWithExtend[] = [
    {
        fingerprint: tuya.fingerprint("TS0505B", ["_TZ3210_mcm6m1ma", "_TZ3210_klsm24op", "_TZ3210_pdqu9pot"]),
        model: "DL41-03-10-R-ZB",
        vendor: "Oz Smart Things",
        description: "Oz Smart RGBW Zigbee downlight 10w",
        extend: [tuya.modernExtend.tuyaLight({colorTemp: {range: [153, 500]}, color: true})],
    },
    makeSwitchDefinition("MG-AU01ZLPV01-NoMeter", "_TZE284_u15pabbc", 1),
    makeSwitchDefinition("MG-AU02ZLPV01-NoMeter", "_TZE284_rip8l748", 2),
    makeSwitchDefinition("MG-AU03ZLPV01-NoMeter", "_TZE284_5w50la7i", 3),
    makeSwitchDefinition("MG-AU04ZLPV01-NoMeter", "_TZE284_kap2fwgs", 4),
    makeSwitchDefinition("MG-AU05ZLPV01-NoMeter", "_TZE284_kgidynmc", 5),
    makeSwitchDefinition("MG-AU06ZLPV01-NoMeter", "_TZE284_qywu19uu", 6),
];
