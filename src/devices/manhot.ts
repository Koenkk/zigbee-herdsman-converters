import {Zcl} from "zigbee-herdsman";
import * as exposes from "../lib/exposes";
import * as m from "../lib/modernExtend";
import * as tuya from "../lib/tuya";
import type {DefinitionWithExtend} from "../lib/types";

const e = exposes.presets;
const ea = exposes.access;
const te = tuya.exposes;

interface ManhotEwelink {
    attributes: {
        networkLed: number;
        acCurrentCurrentValue: number;
        acCurrentVoltageValue: number;
        acCurrentPowerValue: number;
        outletControlProtect: number;
        energyToday: number;
        energyMonth: number;
        energyYesterday: number;
        acCurrentMaxOverloadEnable: number;
        acCurrentMaxOverload: number;
        acVoltageMaxOverloadEnable: number;
        acVoltageMaxOverload: number;
        acPowerMaxOverloadEnable: number;
        acPowerMaxOverload: number;
        totalEnergyConsumption: number;
    };
    commands: never;
    commandResponses: never;
}

export const definitions: DefinitionWithExtend[] = [
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE284_7qc2wlqr", "_TZE2841000000_7qc2wlqr"]),
        model: "BL82-TYZ1",
        vendor: "Manhot",
        description: "Cover motor LPD",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e.battery(),
            te.coverPosition(),
            te.motorDirection(),
            e.binary("auto_power", ea.STATE_SET, "ON", "OFF").withDescription("Manual pull, automatic run"),
        ],
        meta: {
            tuyaDatapoints: [
                [1, "state", tuya.valueConverter.coverAction],
                [2, "position", tuya.valueConverter.coverPosition],
                [3, "position", tuya.valueConverter.raw],
                [5, "motor_direction", tuya.valueConverter.tubularMotorDirection],
                [13, "battery", tuya.valueConverter.raw],
                [6, "auto_power", tuya.valueConverter.onOff],
            ],
        },
    },
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE284_ncc7uahd", "_TZE28C1000000_ncc7uahd"]),
        model: "MH03-1Z-OLED",
        vendor: "Manhot",
        description: "OLED Screen Switch 1 Gang",
        extend: [tuya.modernExtend.tuyaBase({dp: true}), m.deviceEndpoints({endpoints: {l1: 1}})],
        exposes: [
            e.switch().withEndpoint("l1"),
            e.numeric("countdown_1", ea.STATE_SET).withValueMin(0).withValueMax(43200).withUnit("s").withDescription("Timer for switch 1"),

            e.binary("child_lock", ea.STATE_SET, "ON", "OFF").withDescription("Child lock"),
            e.binary("backlight_switch", ea.STATE_SET, "ON", "OFF").withDescription("Backlight switch"),
            e.numeric("backlight_lightness", ea.STATE_SET).withValueMin(1).withValueMax(100).withDescription("Backlight brightness %"),
            e.numeric("displayoff_delay", ea.STATE_SET).withValueMin(10).withValueMax(180).withUnit("s").withDescription("Screen off delay"),
            e.enum("relay_status", ea.STATE_SET, ["off", "on", "memory"]).withDescription("Power-on state"),
            e.enum("light_mode", ea.STATE_SET, ["none", "relay", "pos"]).withDescription("Indicator light state"),
            e
                .enum("on_color", ea.STATE_SET, ["red", "orange", "green", "cyan", "blue", "purple", "magenta", "cold_white", "warm_yellow"])
                .withDescription("Light-on color"),
            e
                .enum("off_color", ea.STATE_SET, ["red", "orange", "green", "cyan", "blue", "purple", "magenta", "cold_white", "warm_yellow"])
                .withDescription("Light-off color"),

            e.text("sw1_name", ea.STATE_SET).withDescription("Set switch 1 name"),
        ],
        meta: {
            multiEndpoint: true,
            tuyaDatapoints: [
                [1, "state_l1", tuya.valueConverter.onOff],
                [7, "countdown_1", tuya.valueConverter.raw],

                [14, "relay_status", tuya.valueConverterBasic.lookup({off: tuya.enum(0), on: tuya.enum(1), memory: tuya.enum(2)})],
                [15, "light_mode", tuya.valueConverterBasic.lookup({none: tuya.enum(0), relay: tuya.enum(1), pos: tuya.enum(2)})],
                [16, "backlight_switch", tuya.valueConverter.onOff],
                [101, "backlight_lightness", tuya.valueConverter.raw],
                [
                    102,
                    "on_color",
                    tuya.valueConverterBasic.lookup({
                        red: tuya.enum(0),
                        orange: tuya.enum(1),
                        green: tuya.enum(2),
                        cyan: tuya.enum(3),
                        blue: tuya.enum(4),
                        purple: tuya.enum(5),
                        magenta: tuya.enum(6),
                        cold_white: tuya.enum(7),
                        warm_yellow: tuya.enum(8),
                    }),
                ],
                [
                    103,
                    "off_color",
                    tuya.valueConverterBasic.lookup({
                        red: tuya.enum(0),
                        orange: tuya.enum(1),
                        green: tuya.enum(2),
                        cyan: tuya.enum(3),
                        blue: tuya.enum(4),
                        purple: tuya.enum(5),
                        magenta: tuya.enum(6),
                        cold_white: tuya.enum(7),
                        warm_yellow: tuya.enum(8),
                    }),
                ],
                [104, "displayoff_delay", tuya.valueConverter.raw],
                [105, "child_lock", tuya.valueConverter.onOff],

                [106, "sw1_name", tuya.valueConverter.raw],
            ],
        },
    },
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE284_dnhhp8ew", "_TZE28C1000000_dnhhp8ew"]),
        model: "MH03-2Z-OLED",
        vendor: "Manhot",
        description: "OLED Screen Switch 2 Gang",
        extend: [tuya.modernExtend.tuyaBase({dp: true}), m.deviceEndpoints({endpoints: {l1: 1, l2: 1}})],
        exposes: [
            e.switch().withEndpoint("l1"),
            e.switch().withEndpoint("l2"),
            e.numeric("countdown_1", ea.STATE_SET).withValueMin(0).withValueMax(43200).withUnit("s").withDescription("Timer for switch 1"),
            e.numeric("countdown_2", ea.STATE_SET).withValueMin(0).withValueMax(43200).withUnit("s").withDescription("Timer for switch 2"),

            e.binary("child_lock", ea.STATE_SET, "ON", "OFF").withDescription("Child lock"),
            e.binary("backlight_switch", ea.STATE_SET, "ON", "OFF").withDescription("Backlight switch"),
            e.numeric("backlight_lightness", ea.STATE_SET).withValueMin(1).withValueMax(100).withDescription("Backlight brightness %"),
            e.numeric("displayoff_delay", ea.STATE_SET).withValueMin(10).withValueMax(180).withUnit("s").withDescription("Screen off delay"),
            e.enum("relay_status", ea.STATE_SET, ["off", "on", "memory"]).withDescription("Power-on state"),
            e.enum("light_mode", ea.STATE_SET, ["none", "relay", "pos"]).withDescription("Indicator light state"),
            e
                .enum("on_color", ea.STATE_SET, ["red", "orange", "green", "cyan", "blue", "purple", "magenta", "cold_white", "warm_yellow"])
                .withDescription("Light-on color"),
            e
                .enum("off_color", ea.STATE_SET, ["red", "orange", "green", "cyan", "blue", "purple", "magenta", "cold_white", "warm_yellow"])
                .withDescription("Light-off color"),

            e.text("sw1_name", ea.STATE_SET).withDescription("Set switch 1 name"),
            e.text("sw2_name", ea.STATE_SET).withDescription("Set switch 2 name"),
            e.enum("press_on_fun", ea.STATE_SET, ["disable", "press_switch_1", "press_switch_2"]).withDescription("Long press all on channel"),
            e.enum("press_off_fun", ea.STATE_SET, ["disable", "press_switch_1", "press_switch_2"]).withDescription("Long press all off channel"),
        ],
        meta: {
            multiEndpoint: true,
            tuyaDatapoints: [
                [1, "state_l1", tuya.valueConverter.onOff],
                [2, "state_l2", tuya.valueConverter.onOff],
                [7, "countdown_1", tuya.valueConverter.raw],
                [8, "countdown_2", tuya.valueConverter.raw],

                [14, "relay_status", tuya.valueConverterBasic.lookup({off: tuya.enum(0), on: tuya.enum(1), memory: tuya.enum(2)})],
                [15, "light_mode", tuya.valueConverterBasic.lookup({none: tuya.enum(0), relay: tuya.enum(1), pos: tuya.enum(2)})],
                [16, "backlight_switch", tuya.valueConverter.onOff],
                [101, "backlight_lightness", tuya.valueConverter.raw],
                [
                    102,
                    "on_color",
                    tuya.valueConverterBasic.lookup({
                        red: tuya.enum(0),
                        orange: tuya.enum(1),
                        green: tuya.enum(2),
                        cyan: tuya.enum(3),
                        blue: tuya.enum(4),
                        purple: tuya.enum(5),
                        magenta: tuya.enum(6),
                        cold_white: tuya.enum(7),
                        warm_yellow: tuya.enum(8),
                    }),
                ],
                [
                    103,
                    "off_color",
                    tuya.valueConverterBasic.lookup({
                        red: tuya.enum(0),
                        orange: tuya.enum(1),
                        green: tuya.enum(2),
                        cyan: tuya.enum(3),
                        blue: tuya.enum(4),
                        purple: tuya.enum(5),
                        magenta: tuya.enum(6),
                        cold_white: tuya.enum(7),
                        warm_yellow: tuya.enum(8),
                    }),
                ],
                [104, "displayoff_delay", tuya.valueConverter.raw],
                [105, "child_lock", tuya.valueConverter.onOff],

                [106, "sw1_name", tuya.valueConverter.raw],
                [107, "sw2_name", tuya.valueConverter.raw],
                [
                    118,
                    "press_on_fun",
                    tuya.valueConverterBasic.lookup({
                        disable: tuya.enum(0),
                        press_switch_1: tuya.enum(1),
                        press_switch_2: tuya.enum(2),
                    }),
                ],
                [
                    119,
                    "press_off_fun",
                    tuya.valueConverterBasic.lookup({
                        disable: tuya.enum(0),
                        press_switch_1: tuya.enum(1),
                        press_switch_2: tuya.enum(2),
                    }),
                ],
            ],
        },
    },
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE284_59dz7ioi", "_TZE28C1000000_59dz7ioi"]),
        model: "MH03-3Z-OLED",
        vendor: "Manhot",
        description: "OLED Screen Switch 3 Gang",
        extend: [tuya.modernExtend.tuyaBase({dp: true}), m.deviceEndpoints({endpoints: {l1: 1, l2: 1, l3: 1}})],
        exposes: [
            e.switch().withEndpoint("l1"),
            e.switch().withEndpoint("l2"),
            e.switch().withEndpoint("l3"),

            e.numeric("countdown_1", ea.STATE_SET).withValueMin(0).withValueMax(43200).withUnit("s").withDescription("Timer for switch 1"),
            e.numeric("countdown_2", ea.STATE_SET).withValueMin(0).withValueMax(43200).withUnit("s").withDescription("Timer for switch 2"),
            e.numeric("countdown_3", ea.STATE_SET).withValueMin(0).withValueMax(43200).withUnit("s").withDescription("Timer for switch 3"),

            e.binary("child_lock", ea.STATE_SET, "ON", "OFF").withDescription("Child lock"),
            e.binary("backlight_switch", ea.STATE_SET, "ON", "OFF").withDescription("Backlight switch"),
            e.numeric("backlight_lightness", ea.STATE_SET).withValueMin(1).withValueMax(100).withDescription("Backlight brightness %"),
            e.numeric("displayoff_delay", ea.STATE_SET).withValueMin(10).withValueMax(180).withUnit("s").withDescription("Screen off delay"),
            e.enum("relay_status", ea.STATE_SET, ["off", "on", "memory"]).withDescription("Power-on state"),
            e.enum("light_mode", ea.STATE_SET, ["none", "relay", "pos"]).withDescription("Indicator light state"),
            e
                .enum("on_color", ea.STATE_SET, ["red", "orange", "green", "cyan", "blue", "purple", "magenta", "cold_white", "warm_yellow"])
                .withDescription("Light-on color"),
            e
                .enum("off_color", ea.STATE_SET, ["red", "orange", "green", "cyan", "blue", "purple", "magenta", "cold_white", "warm_yellow"])
                .withDescription("Light-off color"),

            e.text("sw1_name", ea.STATE_SET).withDescription("Set switch 1 name"),
            e.text("sw2_name", ea.STATE_SET).withDescription("Set switch 2 name"),
            e.text("sw3_name", ea.STATE_SET).withDescription("Set switch 3 name"),
            e
                .enum("press_on_fun", ea.STATE_SET, ["disable", "press_switch_1", "press_switch_2", "press_switch_3"])
                .withDescription("Long press all on channel"),
            e
                .enum("press_off_fun", ea.STATE_SET, ["disable", "press_switch_1", "press_switch_2", "press_switch_3"])
                .withDescription("Long press all off channel"),
        ],
        meta: {
            multiEndpoint: true,
            tuyaDatapoints: [
                [1, "state_l1", tuya.valueConverter.onOff],
                [2, "state_l2", tuya.valueConverter.onOff],
                [3, "state_l3", tuya.valueConverter.onOff],

                [7, "countdown_1", tuya.valueConverter.raw],
                [8, "countdown_2", tuya.valueConverter.raw],
                [9, "countdown_3", tuya.valueConverter.raw],

                [14, "relay_status", tuya.valueConverterBasic.lookup({off: tuya.enum(0), on: tuya.enum(1), memory: tuya.enum(2)})],
                [15, "light_mode", tuya.valueConverterBasic.lookup({none: tuya.enum(0), relay: tuya.enum(1), pos: tuya.enum(2)})],
                [16, "backlight_switch", tuya.valueConverter.onOff],
                [101, "backlight_lightness", tuya.valueConverter.raw],
                [
                    102,
                    "on_color",
                    tuya.valueConverterBasic.lookup({
                        red: tuya.enum(0),
                        orange: tuya.enum(1),
                        green: tuya.enum(2),
                        cyan: tuya.enum(3),
                        blue: tuya.enum(4),
                        purple: tuya.enum(5),
                        magenta: tuya.enum(6),
                        cold_white: tuya.enum(7),
                        warm_yellow: tuya.enum(8),
                    }),
                ],
                [
                    103,
                    "off_color",
                    tuya.valueConverterBasic.lookup({
                        red: tuya.enum(0),
                        orange: tuya.enum(1),
                        green: tuya.enum(2),
                        cyan: tuya.enum(3),
                        blue: tuya.enum(4),
                        purple: tuya.enum(5),
                        magenta: tuya.enum(6),
                        cold_white: tuya.enum(7),
                        warm_yellow: tuya.enum(8),
                    }),
                ],
                [104, "displayoff_delay", tuya.valueConverter.raw],
                [105, "child_lock", tuya.valueConverter.onOff],

                [106, "sw1_name", tuya.valueConverter.raw],
                [107, "sw2_name", tuya.valueConverter.raw],
                [108, "sw3_name", tuya.valueConverter.raw],
                [
                    118,
                    "press_on_fun",
                    tuya.valueConverterBasic.lookup({
                        disable: tuya.enum(0),
                        press_switch_1: tuya.enum(1),
                        press_switch_2: tuya.enum(2),
                        press_switch_3: tuya.enum(3),
                    }),
                ],
                [
                    119,
                    "press_off_fun",
                    tuya.valueConverterBasic.lookup({
                        disable: tuya.enum(0),
                        press_switch_1: tuya.enum(1),
                        press_switch_2: tuya.enum(2),
                        press_switch_3: tuya.enum(3),
                    }),
                ],
            ],
        },
    },
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE284_esnu2jxv", "_TZE28C1000000_esnu2jxv"]),
        model: "MH03-4Z-OLED",
        vendor: "Manhot",
        description: "OLED Screen Switch 4 Gang",
        extend: [tuya.modernExtend.tuyaBase({dp: true}), m.deviceEndpoints({endpoints: {l1: 1, l2: 1, l3: 1, l4: 1}})],
        exposes: [
            e.switch().withEndpoint("l1"),
            e.switch().withEndpoint("l2"),
            e.switch().withEndpoint("l3"),
            e.switch().withEndpoint("l4"),

            e.numeric("countdown_1", ea.STATE_SET).withValueMin(0).withValueMax(43200).withUnit("s").withDescription("Timer for switch 1"),
            e.numeric("countdown_2", ea.STATE_SET).withValueMin(0).withValueMax(43200).withUnit("s").withDescription("Timer for switch 2"),
            e.numeric("countdown_3", ea.STATE_SET).withValueMin(0).withValueMax(43200).withUnit("s").withDescription("Timer for switch 3"),
            e.numeric("countdown_4", ea.STATE_SET).withValueMin(0).withValueMax(43200).withUnit("s").withDescription("Timer for switch 4"),

            e.binary("child_lock", ea.STATE_SET, "ON", "OFF").withDescription("Child lock"),
            e.binary("backlight_switch", ea.STATE_SET, "ON", "OFF").withDescription("Backlight switch"),
            e.numeric("backlight_lightness", ea.STATE_SET).withValueMin(1).withValueMax(100).withDescription("Backlight brightness %"),
            e.numeric("displayoff_delay", ea.STATE_SET).withValueMin(10).withValueMax(180).withUnit("s").withDescription("Screen off delay"),
            e.enum("relay_status", ea.STATE_SET, ["off", "on", "memory"]).withDescription("Power-on state"),
            e.enum("light_mode", ea.STATE_SET, ["none", "relay", "pos"]).withDescription("Indicator light state"),
            e
                .enum("on_color", ea.STATE_SET, ["red", "orange", "green", "cyan", "blue", "purple", "magenta", "cold_white", "warm_yellow"])
                .withDescription("Light-on color"),
            e
                .enum("off_color", ea.STATE_SET, ["red", "orange", "green", "cyan", "blue", "purple", "magenta", "cold_white", "warm_yellow"])
                .withDescription("Light-off color"),

            e.text("sw1_name", ea.STATE_SET).withDescription("Set switch 1 name"),
            e.text("sw2_name", ea.STATE_SET).withDescription("Set switch 2 name"),
            e.text("sw3_name", ea.STATE_SET).withDescription("Set switch 3 name"),
            e.text("sw4_name", ea.STATE_SET).withDescription("Set switch 4 name"),
            e
                .enum("press_on_fun", ea.STATE_SET, ["disable", "press_switch_1", "press_switch_2", "press_switch_3", "press_switch_4"])
                .withDescription("Long press all on channel"),
            e
                .enum("press_off_fun", ea.STATE_SET, ["disable", "press_switch_1", "press_switch_2", "press_switch_3", "press_switch_4"])
                .withDescription("Long press all off channel"),
        ],
        meta: {
            multiEndpoint: true,
            tuyaDatapoints: [
                [1, "state_l1", tuya.valueConverter.onOff],
                [2, "state_l2", tuya.valueConverter.onOff],
                [3, "state_l3", tuya.valueConverter.onOff],
                [4, "state_l4", tuya.valueConverter.onOff],

                [7, "countdown_1", tuya.valueConverter.raw],
                [8, "countdown_2", tuya.valueConverter.raw],
                [9, "countdown_3", tuya.valueConverter.raw],
                [10, "countdown_4", tuya.valueConverter.raw],

                [14, "relay_status", tuya.valueConverterBasic.lookup({off: tuya.enum(0), on: tuya.enum(1), memory: tuya.enum(2)})],
                [15, "light_mode", tuya.valueConverterBasic.lookup({none: tuya.enum(0), relay: tuya.enum(1), pos: tuya.enum(2)})],
                [16, "backlight_switch", tuya.valueConverter.onOff],
                [101, "backlight_lightness", tuya.valueConverter.raw],
                [
                    102,
                    "on_color",
                    tuya.valueConverterBasic.lookup({
                        red: tuya.enum(0),
                        orange: tuya.enum(1),
                        green: tuya.enum(2),
                        cyan: tuya.enum(3),
                        blue: tuya.enum(4),
                        purple: tuya.enum(5),
                        magenta: tuya.enum(6),
                        cold_white: tuya.enum(7),
                        warm_yellow: tuya.enum(8),
                    }),
                ],
                [
                    103,
                    "off_color",
                    tuya.valueConverterBasic.lookup({
                        red: tuya.enum(0),
                        orange: tuya.enum(1),
                        green: tuya.enum(2),
                        cyan: tuya.enum(3),
                        blue: tuya.enum(4),
                        purple: tuya.enum(5),
                        magenta: tuya.enum(6),
                        cold_white: tuya.enum(7),
                        warm_yellow: tuya.enum(8),
                    }),
                ],
                [104, "displayoff_delay", tuya.valueConverter.raw],
                [105, "child_lock", tuya.valueConverter.onOff],

                [106, "sw1_name", tuya.valueConverter.raw],
                [107, "sw2_name", tuya.valueConverter.raw],
                [108, "sw3_name", tuya.valueConverter.raw],
                [109, "sw4_name", tuya.valueConverter.raw],
                [
                    118,
                    "press_on_fun",
                    tuya.valueConverterBasic.lookup({
                        disable: tuya.enum(0),
                        press_switch_1: tuya.enum(1),
                        press_switch_2: tuya.enum(2),
                        press_switch_3: tuya.enum(3),
                        press_switch_4: tuya.enum(4),
                    }),
                ],
                [
                    119,
                    "press_off_fun",
                    tuya.valueConverterBasic.lookup({
                        disable: tuya.enum(0),
                        press_switch_1: tuya.enum(1),
                        press_switch_2: tuya.enum(2),
                        press_switch_3: tuya.enum(3),
                        press_switch_4: tuya.enum(4),
                    }),
                ],
            ],
        },
    },
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE284_zykra2yj", "_TZE28C1000000_zykra2yj", "_TZE284_wkvfb2ld", "_TZE28C1000000_wkvfb2ld"]),
        model: "MH03-6Z-OLED",
        vendor: "Manhot",
        description: "OLED Screen Switch 6 Gang",
        extend: [tuya.modernExtend.tuyaBase({dp: true}), m.deviceEndpoints({endpoints: {l1: 1, l2: 1, l3: 1, l4: 1, l5: 1, l6: 1}})],
        exposes: [
            e.switch().withEndpoint("l1"),
            e.switch().withEndpoint("l2"),
            e.switch().withEndpoint("l3"),
            e.switch().withEndpoint("l4"),
            e.switch().withEndpoint("l5"),
            e.switch().withEndpoint("l6"),

            e.numeric("countdown_1", ea.STATE_SET).withValueMin(0).withValueMax(43200).withUnit("s").withDescription("Timer for switch 1"),
            e.numeric("countdown_2", ea.STATE_SET).withValueMin(0).withValueMax(43200).withUnit("s").withDescription("Timer for switch 2"),
            e.numeric("countdown_3", ea.STATE_SET).withValueMin(0).withValueMax(43200).withUnit("s").withDescription("Timer for switch 3"),
            e.numeric("countdown_4", ea.STATE_SET).withValueMin(0).withValueMax(43200).withUnit("s").withDescription("Timer for switch 4"),
            e.numeric("countdown_5", ea.STATE_SET).withValueMin(0).withValueMax(43200).withUnit("s").withDescription("Timer for switch 5"),
            e.numeric("countdown_6", ea.STATE_SET).withValueMin(0).withValueMax(43200).withUnit("s").withDescription("Timer for switch 6"),

            e.binary("child_lock", ea.STATE_SET, "ON", "OFF").withDescription("Child lock"),
            e.binary("backlight_switch", ea.STATE_SET, "ON", "OFF").withDescription("Backlight switch"),
            e.numeric("backlight_lightness", ea.STATE_SET).withValueMin(1).withValueMax(100).withDescription("Backlight brightness %"),
            e.numeric("displayoff_delay", ea.STATE_SET).withValueMin(10).withValueMax(180).withUnit("s").withDescription("Screen off delay"),
            e.enum("relay_status", ea.STATE_SET, ["off", "on", "memory"]).withDescription("Power-on state"),
            e.enum("light_mode", ea.STATE_SET, ["none", "relay", "pos"]).withDescription("Indicator light state"),
            e
                .enum("on_color", ea.STATE_SET, ["red", "orange", "green", "cyan", "blue", "purple", "magenta", "cold_white", "warm_yellow"])
                .withDescription("Light-on color"),
            e
                .enum("off_color", ea.STATE_SET, ["red", "orange", "green", "cyan", "blue", "purple", "magenta", "cold_white", "warm_yellow"])
                .withDescription("Light-off color"),

            e.text("sw1_name", ea.STATE_SET).withDescription("Set switch 1 name"),
            e.text("sw2_name", ea.STATE_SET).withDescription("Set switch 2 name"),
            e.text("sw3_name", ea.STATE_SET).withDescription("Set switch 3 name"),
            e.text("sw4_name", ea.STATE_SET).withDescription("Set switch 4 name"),
            e.text("sw5_name", ea.STATE_SET).withDescription("Set switch 5 name"),
            e.text("sw6_name", ea.STATE_SET).withDescription("Set switch 6 name"),
            e
                .enum("press_on_fun", ea.STATE_SET, [
                    "disable",
                    "press_switch_1",
                    "press_switch_2",
                    "press_switch_3",
                    "press_switch_4",
                    "press_switch_5",
                    "press_switch_6",
                ])
                .withDescription("Long press all on channel"),
            e
                .enum("press_off_fun", ea.STATE_SET, [
                    "disable",
                    "press_switch_1",
                    "press_switch_2",
                    "press_switch_3",
                    "press_switch_4",
                    "press_switch_5",
                    "press_switch_6",
                ])
                .withDescription("Long press all off channel"),
        ],
        meta: {
            multiEndpoint: true,
            tuyaDatapoints: [
                [1, "state_l1", tuya.valueConverter.onOff],
                [2, "state_l2", tuya.valueConverter.onOff],
                [3, "state_l3", tuya.valueConverter.onOff],
                [4, "state_l4", tuya.valueConverter.onOff],
                [5, "state_l5", tuya.valueConverter.onOff],
                [6, "state_l6", tuya.valueConverter.onOff],

                [7, "countdown_1", tuya.valueConverter.raw],
                [8, "countdown_2", tuya.valueConverter.raw],
                [9, "countdown_3", tuya.valueConverter.raw],
                [10, "countdown_4", tuya.valueConverter.raw],
                [11, "countdown_5", tuya.valueConverter.raw],
                [12, "countdown_6", tuya.valueConverter.raw],

                [14, "relay_status", tuya.valueConverterBasic.lookup({off: tuya.enum(0), on: tuya.enum(1), memory: tuya.enum(2)})],
                [15, "light_mode", tuya.valueConverterBasic.lookup({none: tuya.enum(0), relay: tuya.enum(1), pos: tuya.enum(2)})],
                [16, "backlight_switch", tuya.valueConverter.onOff],
                [101, "backlight_lightness", tuya.valueConverter.raw],
                [
                    102,
                    "on_color",
                    tuya.valueConverterBasic.lookup({
                        red: tuya.enum(0),
                        orange: tuya.enum(1),
                        green: tuya.enum(2),
                        cyan: tuya.enum(3),
                        blue: tuya.enum(4),
                        purple: tuya.enum(5),
                        magenta: tuya.enum(6),
                        cold_white: tuya.enum(7),
                        warm_yellow: tuya.enum(8),
                    }),
                ],
                [
                    103,
                    "off_color",
                    tuya.valueConverterBasic.lookup({
                        red: tuya.enum(0),
                        orange: tuya.enum(1),
                        green: tuya.enum(2),
                        cyan: tuya.enum(3),
                        blue: tuya.enum(4),
                        purple: tuya.enum(5),
                        magenta: tuya.enum(6),
                        cold_white: tuya.enum(7),
                        warm_yellow: tuya.enum(8),
                    }),
                ],
                [104, "displayoff_delay", tuya.valueConverter.raw],
                [105, "child_lock", tuya.valueConverter.onOff],

                [106, "sw1_name", tuya.valueConverter.raw],
                [107, "sw2_name", tuya.valueConverter.raw],
                [108, "sw3_name", tuya.valueConverter.raw],
                [109, "sw4_name", tuya.valueConverter.raw],
                [110, "sw5_name", tuya.valueConverter.raw],
                [111, "sw6_name", tuya.valueConverter.raw],
                [
                    118,
                    "press_on_fun",
                    tuya.valueConverterBasic.lookup({
                        disable: tuya.enum(0),
                        press_switch_1: tuya.enum(1),
                        press_switch_2: tuya.enum(2),
                        press_switch_3: tuya.enum(3),
                        press_switch_4: tuya.enum(4),
                        press_switch_5: tuya.enum(5),
                        press_switch_6: tuya.enum(6),
                    }),
                ],
                [
                    119,
                    "press_off_fun",
                    tuya.valueConverterBasic.lookup({
                        disable: tuya.enum(0),
                        press_switch_1: tuya.enum(1),
                        press_switch_2: tuya.enum(2),
                        press_switch_3: tuya.enum(3),
                        press_switch_4: tuya.enum(4),
                        press_switch_5: tuya.enum(5),
                        press_switch_6: tuya.enum(6),
                    }),
                ],
            ],
        },
    },
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE284_hwv3by9k", "_TZE28C1000000_hwv3by9k", "_TZE284_4ngwn2pj", "_TZE28C1000000_4ngwn2pj"]),
        model: "MH03-8Z-OLED",
        vendor: "Manhot",
        description: "OLED Screen Switch 8 Gang",
        extend: [tuya.modernExtend.tuyaBase({dp: true}), m.deviceEndpoints({endpoints: {l1: 1, l2: 1, l3: 1, l4: 1, l5: 1, l6: 1, l7: 1, l8: 1}})],
        exposes: [
            e.switch().withEndpoint("l1"),
            e.switch().withEndpoint("l2"),
            e.switch().withEndpoint("l3"),
            e.switch().withEndpoint("l4"),
            e.switch().withEndpoint("l5"),
            e.switch().withEndpoint("l6"),
            e.switch().withEndpoint("l7"),
            e.switch().withEndpoint("l8"),

            e.numeric("countdown_1", ea.STATE_SET).withValueMin(0).withValueMax(43200).withUnit("s").withDescription("Timer for switch 1"),
            e.numeric("countdown_2", ea.STATE_SET).withValueMin(0).withValueMax(43200).withUnit("s").withDescription("Timer for switch 2"),
            e.numeric("countdown_3", ea.STATE_SET).withValueMin(0).withValueMax(43200).withUnit("s").withDescription("Timer for switch 3"),
            e.numeric("countdown_4", ea.STATE_SET).withValueMin(0).withValueMax(43200).withUnit("s").withDescription("Timer for switch 4"),
            e.numeric("countdown_5", ea.STATE_SET).withValueMin(0).withValueMax(43200).withUnit("s").withDescription("Timer for switch 5"),
            e.numeric("countdown_6", ea.STATE_SET).withValueMin(0).withValueMax(43200).withUnit("s").withDescription("Timer for switch 6"),
            e.numeric("countdown_7", ea.STATE_SET).withValueMin(0).withValueMax(43200).withUnit("s").withDescription("Timer for switch 7"),
            e.numeric("countdown_8", ea.STATE_SET).withValueMin(0).withValueMax(43200).withUnit("s").withDescription("Timer for switch 8"),

            e.binary("child_lock", ea.STATE_SET, "ON", "OFF").withDescription("Child lock"),
            e.binary("backlight_switch", ea.STATE_SET, "ON", "OFF").withDescription("Backlight switch"),
            e.numeric("backlight_lightness", ea.STATE_SET).withValueMin(1).withValueMax(100).withDescription("Backlight brightness %"),
            e.numeric("displayoff_delay", ea.STATE_SET).withValueMin(10).withValueMax(180).withUnit("s").withDescription("Screen off delay"),
            e.enum("relay_status", ea.STATE_SET, ["off", "on", "memory"]).withDescription("Power-on state"),
            e.enum("light_mode", ea.STATE_SET, ["none", "relay", "pos"]).withDescription("Indicator light state"),
            e
                .enum("on_color", ea.STATE_SET, ["red", "orange", "green", "cyan", "blue", "purple", "magenta", "cold_white", "warm_yellow"])
                .withDescription("Light-on color"),
            e
                .enum("off_color", ea.STATE_SET, ["red", "orange", "green", "cyan", "blue", "purple", "magenta", "cold_white", "warm_yellow"])
                .withDescription("Light-off color"),

            e.text("sw1_name", ea.STATE_SET).withDescription("Set switch 1 name"),
            e.text("sw2_name", ea.STATE_SET).withDescription("Set switch 2 name"),
            e.text("sw3_name", ea.STATE_SET).withDescription("Set switch 3 name"),
            e.text("sw4_name", ea.STATE_SET).withDescription("Set switch 4 name"),
            e.text("sw5_name", ea.STATE_SET).withDescription("Set switch 5 name"),
            e.text("sw6_name", ea.STATE_SET).withDescription("Set switch 6 name"),
            e.text("sw7_name", ea.STATE_SET).withDescription("Set switch 7 name"),
            e.text("sw8_name", ea.STATE_SET).withDescription("Set switch 8 name"),
            e
                .enum("press_on_fun", ea.STATE_SET, [
                    "disable",
                    "press_switch_1",
                    "press_switch_2",
                    "press_switch_3",
                    "press_switch_4",
                    "press_switch_5",
                    "press_switch_6",
                    "press_switch_7",
                    "press_switch_8",
                ])
                .withDescription("Long press all on channel"),
            e
                .enum("press_off_fun", ea.STATE_SET, [
                    "disable",
                    "press_switch_1",
                    "press_switch_2",
                    "press_switch_3",
                    "press_switch_4",
                    "press_switch_5",
                    "press_switch_6",
                    "press_switch_7",
                    "press_switch_8",
                ])
                .withDescription("Long press all off channel"),
        ],
        meta: {
            multiEndpoint: true,
            tuyaDatapoints: [
                [1, "state_l1", tuya.valueConverter.onOff],
                [2, "state_l2", tuya.valueConverter.onOff],
                [3, "state_l3", tuya.valueConverter.onOff],
                [4, "state_l4", tuya.valueConverter.onOff],
                [5, "state_l5", tuya.valueConverter.onOff],
                [6, "state_l6", tuya.valueConverter.onOff],
                [114, "state_l7", tuya.valueConverter.onOff],
                [115, "state_l8", tuya.valueConverter.onOff],

                [7, "countdown_1", tuya.valueConverter.raw],
                [8, "countdown_2", tuya.valueConverter.raw],
                [9, "countdown_3", tuya.valueConverter.raw],
                [10, "countdown_4", tuya.valueConverter.raw],
                [11, "countdown_5", tuya.valueConverter.raw],
                [12, "countdown_6", tuya.valueConverter.raw],
                [116, "countdown_7", tuya.valueConverter.raw],
                [117, "countdown_8", tuya.valueConverter.raw],

                [14, "relay_status", tuya.valueConverterBasic.lookup({off: tuya.enum(0), on: tuya.enum(1), memory: tuya.enum(2)})],
                [15, "light_mode", tuya.valueConverterBasic.lookup({none: tuya.enum(0), relay: tuya.enum(1), pos: tuya.enum(2)})],
                [16, "backlight_switch", tuya.valueConverter.onOff],
                [101, "backlight_lightness", tuya.valueConverter.raw],
                [
                    102,
                    "on_color",
                    tuya.valueConverterBasic.lookup({
                        red: tuya.enum(0),
                        orange: tuya.enum(1),
                        green: tuya.enum(2),
                        cyan: tuya.enum(3),
                        blue: tuya.enum(4),
                        purple: tuya.enum(5),
                        magenta: tuya.enum(6),
                        cold_white: tuya.enum(7),
                        warm_yellow: tuya.enum(8),
                    }),
                ],
                [
                    103,
                    "off_color",
                    tuya.valueConverterBasic.lookup({
                        red: tuya.enum(0),
                        orange: tuya.enum(1),
                        green: tuya.enum(2),
                        cyan: tuya.enum(3),
                        blue: tuya.enum(4),
                        purple: tuya.enum(5),
                        magenta: tuya.enum(6),
                        cold_white: tuya.enum(7),
                        warm_yellow: tuya.enum(8),
                    }),
                ],
                [104, "displayoff_delay", tuya.valueConverter.raw],
                [105, "child_lock", tuya.valueConverter.onOff],

                [106, "sw1_name", tuya.valueConverter.raw],
                [107, "sw2_name", tuya.valueConverter.raw],
                [108, "sw3_name", tuya.valueConverter.raw],
                [109, "sw4_name", tuya.valueConverter.raw],
                [110, "sw5_name", tuya.valueConverter.raw],
                [111, "sw6_name", tuya.valueConverter.raw],
                [112, "sw7_name", tuya.valueConverter.raw],
                [113, "sw8_name", tuya.valueConverter.raw],
                [
                    118,
                    "press_on_fun",
                    tuya.valueConverterBasic.lookup({
                        disable: tuya.enum(0),
                        press_switch_1: tuya.enum(1),
                        press_switch_2: tuya.enum(2),
                        press_switch_3: tuya.enum(3),
                        press_switch_4: tuya.enum(4),
                        press_switch_5: tuya.enum(5),
                        press_switch_6: tuya.enum(6),
                        press_switch_7: tuya.enum(7),
                        press_switch_8: tuya.enum(8),
                    }),
                ],
                [
                    119,
                    "press_off_fun",
                    tuya.valueConverterBasic.lookup({
                        disable: tuya.enum(0),
                        press_switch_1: tuya.enum(1),
                        press_switch_2: tuya.enum(2),
                        press_switch_3: tuya.enum(3),
                        press_switch_4: tuya.enum(4),
                        press_switch_5: tuya.enum(5),
                        press_switch_6: tuya.enum(6),
                        press_switch_7: tuya.enum(7),
                        press_switch_8: tuya.enum(8),
                    }),
                ],
            ],
        },
    },
    {
        fingerprint: [{modelID: "ZBC-ZB1GSP", manufacturerName: "Zbeacon"}],
        model: "ZBC-ZB1GSP",
        vendor: "Manhot",
        description: "DIN rail smart switch with power monitoring",
        extend: [
            m.deviceAddCustomCluster("customClusterEwelink", {
                name: "customClusterEwelink",
                ID: 0xfc11,
                attributes: {
                    networkLed: {name: "networkLed", ID: 0x0001, type: Zcl.DataType.BOOLEAN, write: true},
                    acCurrentCurrentValue: {name: "acCurrentCurrentValue", ID: 0x7004, type: Zcl.DataType.UINT32},
                    acCurrentVoltageValue: {name: "acCurrentVoltageValue", ID: 0x7005, type: Zcl.DataType.UINT32},
                    acCurrentPowerValue: {name: "acCurrentPowerValue", ID: 0x7006, type: Zcl.DataType.UINT32},
                    outletControlProtect: {name: "outletControlProtect", ID: 0x7007, type: Zcl.DataType.UINT8, write: true},
                    energyToday: {name: "energyToday", ID: 0x7009, type: Zcl.DataType.UINT32},
                    energyMonth: {name: "energyMonth", ID: 0x700a, type: Zcl.DataType.UINT32},
                    energyYesterday: {name: "energyYesterday", ID: 0x700b, type: Zcl.DataType.UINT32},
                    acCurrentMaxOverloadEnable: {name: "acCurrentMaxOverloadEnable", ID: 0x700c, type: Zcl.DataType.UINT8, write: true},
                    acCurrentMaxOverload: {name: "acCurrentMaxOverload", ID: 0x700d, type: Zcl.DataType.UINT32, write: true},
                    acVoltageMaxOverloadEnable: {name: "acVoltageMaxOverloadEnable", ID: 0x700e, type: Zcl.DataType.UINT8, write: true},
                    acVoltageMaxOverload: {name: "acVoltageMaxOverload", ID: 0x700f, type: Zcl.DataType.UINT32, write: true},
                    acPowerMaxOverloadEnable: {name: "acPowerMaxOverloadEnable", ID: 0x7010, type: Zcl.DataType.UINT8, write: true},
                    acPowerMaxOverload: {name: "acPowerMaxOverload", ID: 0x7011, type: Zcl.DataType.UINT32, write: true},
                    totalEnergyConsumption: {name: "totalEnergyConsumption", ID: 0x701e, type: Zcl.DataType.UINT32},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.onOff({configureReporting: false, skipDuplicateTransaction: true}),
            m.binary<"customClusterEwelink", ManhotEwelink>({
                name: "network_indicator",
                cluster: "customClusterEwelink",
                attribute: "networkLed",
                description: "Turn off/on the blue online status network indicator",
                valueOn: [true, 1],
                valueOff: [false, 0],
                entityCategory: "config",
            }),
            m.numeric<"customClusterEwelink", ManhotEwelink>({
                name: "power",
                cluster: "customClusterEwelink",
                attribute: "acCurrentPowerValue",
                description: "Active power",
                unit: "W",
                scale: 1000,
                access: "STATE_GET",
                reporting: {min: "10_SECONDS", max: "MAX", change: 0},
            }),
            m.numeric<"customClusterEwelink", ManhotEwelink>({
                name: "current",
                cluster: "customClusterEwelink",
                attribute: "acCurrentCurrentValue",
                description: "Current",
                unit: "A",
                scale: 1000,
                access: "STATE_GET",
                reporting: {min: "10_SECONDS", max: "MAX", change: 2},
            }),
            m.numeric<"customClusterEwelink", ManhotEwelink>({
                name: "voltage",
                cluster: "customClusterEwelink",
                attribute: "acCurrentVoltageValue",
                description: "Voltage",
                unit: "V",
                scale: 1000,
                access: "STATE_GET",
            }),
            m.numeric<"customClusterEwelink", ManhotEwelink>({
                name: "energy_today",
                cluster: "customClusterEwelink",
                attribute: "energyToday",
                description: "Energy consumed today",
                unit: "kWh",
                scale: 1000,
                access: "STATE_GET",
                reporting: {min: "1_MINUTE", max: "1_HOUR", change: 50},
            }),
            m.numeric<"customClusterEwelink", ManhotEwelink>({
                name: "energy_yesterday",
                cluster: "customClusterEwelink",
                attribute: "energyYesterday",
                homeassistant: {stateClass: null},
                description: "Energy consumed yesterday",
                unit: "kWh",
                scale: 1000,
                access: "STATE_GET",
                reporting: {min: "1_MINUTE", max: "1_HOUR", change: 50},
            }),
            m.numeric<"customClusterEwelink", ManhotEwelink>({
                name: "energy_month",
                cluster: "customClusterEwelink",
                attribute: "energyMonth",
                description: "Energy consumed this month",
                unit: "kWh",
                scale: 1000,
                access: "STATE_GET",
                reporting: {min: "1_MINUTE", max: "1_HOUR", change: 50},
            }),
            m.numeric<"customClusterEwelink", ManhotEwelink>({
                name: "energy",
                cluster: "customClusterEwelink",
                attribute: "totalEnergyConsumption",
                description: "Total energy consumed",
                unit: "kWh",
                scale: 1000,
                access: "STATE_GET",
                reporting: {min: "1_MINUTE", max: "1_HOUR", change: 50},
            }),
            m.binary<"customClusterEwelink", ManhotEwelink>({
                name: "outlet_control_protect",
                cluster: "customClusterEwelink",
                attribute: "outletControlProtect",
                description: "Overload protection",
                valueOn: [true, 1],
                valueOff: [false, 0],
                entityCategory: "config",
            }),
            m.binary<"customClusterEwelink", ManhotEwelink>({
                name: "ac_current_max_overload_enable",
                cluster: "customClusterEwelink",
                attribute: "acCurrentMaxOverloadEnable",
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                description: "AC current overload protection enable",
                entityCategory: "config",
            }),
            m.numeric<"customClusterEwelink", ManhotEwelink>({
                name: "ac_current_max_overload",
                cluster: "customClusterEwelink",
                attribute: "acCurrentMaxOverload",
                description: "AC current overload threshold",
                unit: "A",
                scale: 1000,
                valueMin: 0.1,
                valueMax: 63,
                valueStep: 0.1,
                entityCategory: "config",
            }),
            m.binary<"customClusterEwelink", ManhotEwelink>({
                name: "ac_voltage_max_overload_enable",
                cluster: "customClusterEwelink",
                attribute: "acVoltageMaxOverloadEnable",
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                description: "AC voltage overload protection enable",
                entityCategory: "config",
            }),
            m.numeric<"customClusterEwelink", ManhotEwelink>({
                name: "ac_voltage_max_overload",
                cluster: "customClusterEwelink",
                attribute: "acVoltageMaxOverload",
                description: "AC voltage overload threshold",
                unit: "V",
                scale: 1000,
                valueMin: 85,
                valueMax: 277,
                valueStep: 1,
                entityCategory: "config",
            }),
            m.binary<"customClusterEwelink", ManhotEwelink>({
                name: "ac_power_max_overload_enable",
                cluster: "customClusterEwelink",
                attribute: "acPowerMaxOverloadEnable",
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                description: "AC power overload protection enable",
                entityCategory: "config",
            }),
            m.numeric<"customClusterEwelink", ManhotEwelink>({
                name: "ac_power_max_overload",
                cluster: "customClusterEwelink",
                attribute: "acPowerMaxOverload",
                description: "AC power overload threshold",
                unit: "W",
                scale: 1000,
                valueMin: 10,
                valueMax: 13860,
                valueStep: 1,
                entityCategory: "config",
            }),
        ],
    },
];
