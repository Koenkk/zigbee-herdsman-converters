import * as exposes from "../lib/exposes";
import * as tuya from "../lib/tuya";
import {createTuyaLedColorSupport} from "../lib/tuya/ledColor";
import type {DefinitionWithExtend} from "../lib/types";

const e = exposes.presets;
const ea = exposes.access;

const led1Gang = createTuyaLedColorSupport({datapoint: 107, gangCount: 1});
const led2Gang = createTuyaLedColorSupport({datapoint: 107, gangCount: 2});
const led3Gang = createTuyaLedColorSupport({datapoint: 107, gangCount: 3});
const led4Gang = createTuyaLedColorSupport({datapoint: 107, gangCount: 4});
const led5Gang = createTuyaLedColorSupport({datapoint: 107, gangCount: 5});
const led6Gang = createTuyaLedColorSupport({datapoint: 107, gangCount: 6});

export const definitions: DefinitionWithExtend[] = [
    {
        fingerprint: tuya.fingerprint("TS0505B", ["_TZ3210_mcm6m1ma", "_TZ3210_klsm24op", "_TZ3210_pdqu9pot"]),
        model: "DL41-03-10-R-ZB",
        vendor: "Oz Smart Things",
        description: "Oz Smart RGBW Zigbee downlight 10w",
        extend: [tuya.modernExtend.tuyaLight({colorTemp: {range: [153, 500]}, color: true})],
    },
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE284_u15pabbc"]),
        model: "MG-AU01ZLPV01-NoMeter",
        vendor: "Oz Smart Things",
        description: "1 gang light switch",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        fromZigbee: [led1Gang.fromZigbee],
        toZigbee: [led1Gang.toZigbee],
        exposes: [
            tuya.exposes.switch().withEndpoint("l1"),
            e.binary("backlight_switch", ea.STATE_SET, "ON", "OFF").withDescription("Turns the backlight on or off"),
            ...led1Gang.exposes,
        ],
        endpoint: () => ({l1: 1}),
        meta: {
            multiEndpoint: true,
            tuyaDatapoints: [
                [1, "state_l1", tuya.valueConverter.onOff],
                [16, "backlight_switch", tuya.valueConverter.onOff],
            ],
        },
    },
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE284_rip8l748"]),
        model: "MG-AU02ZLPV01-NoMeter",
        vendor: "Oz Smart Things",
        description: "2 gang light switch",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        fromZigbee: [led2Gang.fromZigbee],
        toZigbee: [led2Gang.toZigbee],
        exposes: [
            tuya.exposes.switch().withEndpoint("l1"),
            tuya.exposes.switch().withEndpoint("l2"),
            e.binary("backlight_switch", ea.STATE_SET, "ON", "OFF").withDescription("Turns the backlight on or off"),
            ...led2Gang.exposes,
        ],
        endpoint: () => ({l1: 1, l2: 1}),
        meta: {
            multiEndpoint: true,
            tuyaDatapoints: [
                [1, "state_l1", tuya.valueConverter.onOff],
                [2, "state_l2", tuya.valueConverter.onOff],
                [16, "backlight_switch", tuya.valueConverter.onOff],
            ],
        },
    },
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE284_5w50la7i"]),
        model: "MG-AU03ZLPV01-NoMeter",
        vendor: "Oz Smart Things",
        description: "3 gang light switch",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        fromZigbee: [led3Gang.fromZigbee],
        toZigbee: [led3Gang.toZigbee],
        exposes: [
            tuya.exposes.switch().withEndpoint("l1"),
            tuya.exposes.switch().withEndpoint("l2"),
            tuya.exposes.switch().withEndpoint("l3"),
            e.binary("backlight_switch", ea.STATE_SET, "ON", "OFF").withDescription("Turns the backlight on or off"),
            ...led3Gang.exposes,
        ],
        endpoint: () => ({l1: 1, l2: 1, l3: 1}),
        meta: {
            multiEndpoint: true,
            tuyaDatapoints: [
                [1, "state_l1", tuya.valueConverter.onOff],
                [2, "state_l2", tuya.valueConverter.onOff],
                [3, "state_l3", tuya.valueConverter.onOff],
                [16, "backlight_switch", tuya.valueConverter.onOff],
            ],
        },
    },
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE284_kap2fwgs"]),
        model: "MG-AU04ZLPV01-NoMeter",
        vendor: "Oz Smart Things",
        description: "4 gang light switch",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        fromZigbee: [led4Gang.fromZigbee],
        toZigbee: [led4Gang.toZigbee],
        exposes: [
            tuya.exposes.switch().withEndpoint("l1"),
            tuya.exposes.switch().withEndpoint("l2"),
            tuya.exposes.switch().withEndpoint("l3"),
            tuya.exposes.switch().withEndpoint("l4"),
            e.binary("backlight_switch", ea.STATE_SET, "ON", "OFF").withDescription("Turns the backlight on or off"),
            ...led4Gang.exposes,
        ],
        endpoint: () => ({l1: 1, l2: 1, l3: 1, l4: 1}),
        meta: {
            multiEndpoint: true,
            tuyaDatapoints: [
                [1, "state_l1", tuya.valueConverter.onOff],
                [2, "state_l2", tuya.valueConverter.onOff],
                [3, "state_l3", tuya.valueConverter.onOff],
                [4, "state_l4", tuya.valueConverter.onOff],
                [16, "backlight_switch", tuya.valueConverter.onOff],
            ],
        },
    },
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE284_kgidynmc"]),
        model: "MG-AU05ZLPV01-NoMeter",
        vendor: "Oz Smart Things",
        description: "5 gang light switch",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        fromZigbee: [led5Gang.fromZigbee],
        toZigbee: [led5Gang.toZigbee],
        exposes: [
            tuya.exposes.switch().withEndpoint("l1"),
            tuya.exposes.switch().withEndpoint("l2"),
            tuya.exposes.switch().withEndpoint("l3"),
            tuya.exposes.switch().withEndpoint("l4"),
            tuya.exposes.switch().withEndpoint("l5"),
            e.binary("backlight_switch", ea.STATE_SET, "ON", "OFF").withDescription("Turns the backlight on or off"),
            ...led5Gang.exposes,
        ],
        endpoint: () => ({l1: 1, l2: 1, l3: 1, l4: 1, l5: 1}),
        meta: {
            multiEndpoint: true,
            tuyaDatapoints: [
                [1, "state_l1", tuya.valueConverter.onOff],
                [2, "state_l2", tuya.valueConverter.onOff],
                [3, "state_l3", tuya.valueConverter.onOff],
                [4, "state_l4", tuya.valueConverter.onOff],
                [5, "state_l5", tuya.valueConverter.onOff],
                [16, "backlight_switch", tuya.valueConverter.onOff],
            ],
        },
    },
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE284_qywu19uu"]),
        model: "MG-AU06ZLPV01-NoMeter",
        vendor: "Oz Smart Things",
        description: "6 gang light switch",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        fromZigbee: [led6Gang.fromZigbee],
        toZigbee: [led6Gang.toZigbee],
        exposes: [
            tuya.exposes.switch().withEndpoint("l1"),
            tuya.exposes.switch().withEndpoint("l2"),
            tuya.exposes.switch().withEndpoint("l3"),
            tuya.exposes.switch().withEndpoint("l4"),
            tuya.exposes.switch().withEndpoint("l5"),
            tuya.exposes.switch().withEndpoint("l6"),
            e.binary("backlight_switch", ea.STATE_SET, "ON", "OFF").withDescription("Turns the backlight on or off"),
            ...led6Gang.exposes,
        ],
        endpoint: () => ({l1: 1, l2: 1, l3: 1, l4: 1, l5: 1, l6: 1}),
        meta: {
            multiEndpoint: true,
            tuyaDatapoints: [
                [1, "state_l1", tuya.valueConverter.onOff],
                [2, "state_l2", tuya.valueConverter.onOff],
                [3, "state_l3", tuya.valueConverter.onOff],
                [4, "state_l4", tuya.valueConverter.onOff],
                [5, "state_l5", tuya.valueConverter.onOff],
                [6, "state_l6", tuya.valueConverter.onOff],
                [16, "backlight_switch", tuya.valueConverter.onOff],
            ],
        },
    },
];
