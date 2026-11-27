import * as fz from "../converters/fromZigbee";
import * as exposes from "../lib/exposes";
import * as legacy from "../lib/legacy";
import * as m from "../lib/modernExtend";
import * as reporting from "../lib/reporting";
import * as tuya from "../lib/tuya";
import type {DefinitionWithExtend, Expose, Tuya} from "../lib/types";

const e = exposes.presets;
const ea = exposes.access;

// The load buttons of the QA scene keypads switch their load or, in scene mode, send the action
// switch_<n>_scene on the datapoint of their number.
const switchMode = tuya.valueConverterBasic.lookup({switch: tuya.enum(0), scene: tuya.enum(1)});
const switchModeExpose = () =>
    e
        .enum("switch_mode", ea.STATE_SET, ["switch", "scene"])
        .withDescription("switch: the button switches its load, scene: the button sends the action switch_<n>_scene")
        .withCategory("config");

// QA Premium scene keypads (PLUS): the scene buttons report single, double and long press, and each
// load button has its own mode, timer and power on behavior.
function qaPremiumKeypad(model: string, manufacturerName: string, buttons: number): DefinitionWithExtend {
    const endpoints = buttons === 1 ? [""] : Array.from({length: buttons}, (_, i) => `l${i + 1}`);
    const firstSceneDp = buttons === 6 ? 7 : 5;
    const key = (name: string, endpoint: string) => (endpoint ? `${name}_${endpoint}` : name);
    const datapoints: Tuya.MetaTuyaDataPoints = [
        [38, "power_on_behavior", tuya.valueConverter.powerOnBehaviorEnum],
        [101, "backlight_brightness", tuya.valueConverter.raw],
    ];
    const actions: string[] = [];
    const exposed: Expose[] = [];
    endpoints.forEach((endpoint, i) => {
        const n = i + 1;
        datapoints.push(
            [n, "action", tuya.valueConverter.static(`switch_${n}_scene`)],
            [
                firstSceneDp + i,
                "action",
                tuya.valueConverterBasic.lookup({
                    [`scene_${n}_single`]: tuya.enum(0),
                    [`scene_${n}_double`]: tuya.enum(1),
                    [`scene_${n}_hold`]: tuya.enum(2),
                }),
            ],
            [17 + n, key("switch_mode", endpoint), switchMode],
            [23 + n, key("state", endpoint), tuya.valueConverter.onOff],
            [29 + n, key("countdown", endpoint), tuya.valueConverter.countdown],
        );
        actions.push(`switch_${n}_scene`, `scene_${n}_single`, `scene_${n}_double`, `scene_${n}_hold`);
        const perButton: Expose[] = [e.switch(), switchModeExpose(), tuya.exposes.countdown()];
        // A one button keypad only has the power on behavior of datapoint 38, for the whole device
        if (buttons > 1) {
            datapoints.push([38 + n, key("power_on_behavior", endpoint), tuya.valueConverter.powerOnBehaviorEnum]);
            perButton.push(e.power_on_behavior(["off", "on", "previous"]));
        }
        exposed.push(...(endpoint ? perButton.map((expose) => expose.withEndpoint(endpoint)) : perButton));
    });
    exposed.push(
        e.power_on_behavior(["off", "on", "previous"]),
        e.action(actions),
        e.numeric("backlight_brightness", ea.STATE_SET).withValueMin(0).withValueMax(100).withUnit("%").withDescription("Backlight brightness"),
    );
    return {
        fingerprint: tuya.fingerprint("TS0601", [manufacturerName]),
        model,
        vendor: "QA",
        description: `${buttons} channel premium scene switch`,
        extend: [
            tuya.modernExtend.tuyaBase({dp: true}),
            ...(buttons > 1 ? [m.deviceEndpoints({endpoints: Object.fromEntries(endpoints.map((endpoint) => [endpoint, 1]))})] : []),
        ],
        exposes: exposed,
        meta: {tuyaDatapoints: datapoints},
    };
}

export const definitions: DefinitionWithExtend[] = [
    {
        fingerprint: tuya.fingerprint("TS0726", ["_TZ3000_wopf2sox"]),
        model: "QAT42Z1",
        vendor: "QA",
        description: "1 channel scene switch",
        extend: [
            tuya.clusters.addTuyaGenOnOffCluster(),
            m.deviceEndpoints({endpoints: {l1: 1}}),
            tuya.modernExtend.tuyaBase(),
            tuya.modernExtend.tuyaOnOff({endpoints: ["l1"], powerOnBehavior2: true, backlightModeOffOn: true}),
            m.actionEnumLookup<"genOnOff", tuya.TuyaGenOnOff, ["commandTuyaAction"]>({
                cluster: "genOnOff",
                commands: ["commandTuyaAction"],
                attribute: "value",
                actionLookup: {button: 0},
                buttonLookup: {
                    "1_up": 4,
                    "1_down": 1,
                    "2_up": 5,
                    "2_down": 2,
                    "3_up": 6,
                    "3_down": 3,
                },
            }),
        ],
    },
    {
        fingerprint: tuya.fingerprint("TS0726", ["_TZ3000_ssup6h68"]),
        model: "QAT42Z2",
        vendor: "QA",
        description: "2 channel scene switch",
        meta: {multiEndpoint: true},
        extend: [
            tuya.modernExtend.tuyaBase(),
            tuya.clusters.addTuyaGenOnOffCluster(),
            m.deviceEndpoints({endpoints: {l1: 1, l2: 2}}),
            tuya.modernExtend.tuyaOnOff({endpoints: ["l1", "l2"], powerOnBehavior2: true, backlightModeOffOn: true}),
            m.actionEnumLookup<"genOnOff", tuya.TuyaGenOnOff, ["commandTuyaAction"]>({
                cluster: "genOnOff",
                commands: ["commandTuyaAction"],
                attribute: "value",
                actionLookup: {button: 0},
                buttonLookup: {
                    "1_up": 4,
                    "1_down": 1,
                    "2_up": 5,
                    "2_down": 2,
                    "3_up": 6,
                    "3_down": 3,
                },
            }),
        ],
    },
    {
        fingerprint: tuya.fingerprint("TS0726", ["_TZ3000_kt6xxa4o"]),
        model: "QAT42Z3",
        vendor: "QA",
        description: "3 channel scene switch",
        meta: {multiEndpoint: true},
        extend: [
            tuya.modernExtend.tuyaBase(),
            tuya.clusters.addTuyaGenOnOffCluster(),
            m.deviceEndpoints({endpoints: {l1: 1, l2: 2, l3: 3}}),
            tuya.modernExtend.tuyaOnOff({endpoints: ["l1", "l2", "l3"], powerOnBehavior2: true, backlightModeOffOn: true}),
            m.actionEnumLookup<"genOnOff", tuya.TuyaGenOnOff, ["commandTuyaAction"]>({
                cluster: "genOnOff",
                commands: ["commandTuyaAction"],
                attribute: "value",
                actionLookup: {button: 0},
                buttonLookup: {
                    "1_up": 4,
                    "1_down": 1,
                    "2_up": 5,
                    "2_down": 2,
                    "3_up": 6,
                    "3_down": 3,
                },
            }),
        ],
    },
    {
        fingerprint: tuya.fingerprint("TS000F", ["_TZ3210_a2erlvb8"]),
        model: "QARZ1DC",
        vendor: "QA",
        description: "1 channel switch",
        extend: [m.deviceEndpoints({endpoints: {l1: 1}}), tuya.modernExtend.tuyaBase(), tuya.modernExtend.tuyaOnOff({endpoints: ["l1"]})],
    },
    {
        fingerprint: tuya.fingerprint("TS0001", ["_TZ3000_gtdswg8k", "_TZ3000_qh6qjuan"]),
        model: "QARZDC1LR",
        vendor: "QA",
        description: "1 channel long range switch",
        extend: [
            tuya.modernExtend.tuyaBase(),
            m.deviceEndpoints({endpoints: {l1: 1}}),
            tuya.modernExtend.tuyaOnOff({endpoints: ["l1"], switchType: true}),
        ],
    },
    {
        fingerprint: tuya.fingerprint("TS0002", ["_TZ3000_rfjctviq", "_TZ3210_pdnwpnz5", "_TZ3210_a2erlvb8", "_TZ3000_yxmafzmd"]),
        model: "QARZ2LR",
        vendor: "QA",
        description: "2 channel long range switch",
        meta: {multiEndpoint: true},
        extend: [
            tuya.modernExtend.tuyaBase(),
            m.deviceEndpoints({endpoints: {l1: 1, l2: 2}}),
            tuya.modernExtend.tuyaOnOff({endpoints: ["l1", "l2"], switchType: true}),
        ],
    },
    {
        fingerprint: tuya.fingerprint("TS0003", ["_TZ3000_zeuulson", "_TZ33000_d9yfgzur"]),
        model: "QARZ3LR",
        vendor: "QA",
        description: "3 channel long range switch",
        meta: {multiEndpoint: true},
        extend: [
            tuya.modernExtend.tuyaBase(),
            m.deviceEndpoints({endpoints: {l1: 1, l2: 2, l3: 3}}),
            tuya.modernExtend.tuyaOnOff({endpoints: ["l1", "l2", "l3"], switchType: true}),
        ],
    },
    {
        fingerprint: tuya.fingerprint("TS0004", ["_TZ3000_wwtnshol"]),
        model: "QARZ4LR",
        vendor: "QA",
        description: "4 channel long range switch",
        meta: {multiEndpoint: true},
        extend: [
            tuya.modernExtend.tuyaBase(),
            m.deviceEndpoints({endpoints: {l1: 1, l2: 2, l3: 3, l4: 4}}),
            tuya.modernExtend.tuyaOnOff({endpoints: ["l1", "l2", "l3", "l4"], switchType: true}),
        ],
    },
    {
        fingerprint: tuya.fingerprint("TS0001", ["_TZ3000_dov0a3p1"]),
        model: "QAT42Z1H",
        vendor: "QA",
        description: "1 channel wall switch",
        extend: [
            tuya.modernExtend.tuyaBase(),
            m.deviceEndpoints({endpoints: {l1: 1}}),
            tuya.modernExtend.tuyaOnOff({endpoints: ["l1"], backlightModeOffOn: true}),
        ],
    },
    {
        fingerprint: tuya.fingerprint("TS0002", ["_TZ3000_gkesadus"]),
        model: "QAT42Z2H",
        vendor: "QA",
        description: "2 channel wall switch",
        meta: {multiEndpoint: true},
        extend: [
            tuya.modernExtend.tuyaBase(),
            m.deviceEndpoints({endpoints: {l1: 1, l2: 2}}),
            tuya.modernExtend.tuyaOnOff({endpoints: ["l1", "l2"], backlightModeOffOn: true}),
        ],
    },
    {
        fingerprint: tuya.fingerprint("TS0003", ["_TZ3000_pmsxmttq", "_TZ3000_0q5fjqgw"]),
        model: "QAT42Z3H",
        vendor: "QA",
        description: "3 channel wall switch",
        meta: {multiEndpoint: true},
        extend: [
            tuya.modernExtend.tuyaBase(),
            m.deviceEndpoints({endpoints: {left: 1, center: 2, right: 3}}),
            tuya.modernExtend.tuyaOnOff({endpoints: ["left", "center", "right"], backlightModeOffOn: true}),
        ],
    },
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE204_kyzjsjo3"]),
        model: "QAT44Z4H",
        vendor: "QA",
        description: "4 channel wall switch",
        exposes: [
            e.switch().withEndpoint("l1").setAccess("state", ea.STATE_SET),
            e.switch().withEndpoint("l2").setAccess("state", ea.STATE_SET),
            e.switch().withEndpoint("l3").setAccess("state", ea.STATE_SET),
            e.switch().withEndpoint("l4").setAccess("state", ea.STATE_SET),
        ],
        fromZigbee: [legacy.fz.tuya_switch],
        toZigbee: [legacy.tz.tuya_switch_state],
        meta: {multiEndpoint: true},
        endpoint: (device) => {
            return {l1: 1, l2: 1, l3: 1, l4: 1};
        },
        configure: async (device, coordinatorEndpoint, logger) => {
            await reporting.bind(device.getEndpoint(1), coordinatorEndpoint, ["genOnOff"]);
            await reporting.bind(device.getEndpoint(2), coordinatorEndpoint, ["genOnOff"]);
            await reporting.bind(device.getEndpoint(3), coordinatorEndpoint, ["genOnOff"]);
            await reporting.bind(device.getEndpoint(4), coordinatorEndpoint, ["genOnOff"]);
            // Reports itself as battery which is not correct: https://github.com/Koenkk/zigbee2mqtt/issues/6190
            device.powerSource = "Mains (single phase)";
            device.save();
        },
    },
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE204_4cl0dzt4"]),
        model: "QAT44Z6H",
        vendor: "QA",
        description: "6 channel wall switch",
        exposes: [
            e.switch().withEndpoint("l1").setAccess("state", ea.STATE_SET),
            e.switch().withEndpoint("l2").setAccess("state", ea.STATE_SET),
            e.switch().withEndpoint("l3").setAccess("state", ea.STATE_SET),
            e.switch().withEndpoint("l4").setAccess("state", ea.STATE_SET),
            e.switch().withEndpoint("l5").setAccess("state", ea.STATE_SET),
            e.switch().withEndpoint("l6").setAccess("state", ea.STATE_SET),
        ],
        fromZigbee: [legacy.fz.tuya_switch],
        toZigbee: [legacy.tz.tuya_switch_state],
        meta: {multiEndpoint: true},
        endpoint: (device) => {
            return {l1: 1, l2: 1, l3: 1, l4: 1, l5: 1, l6: 1};
        },
        configure: async (device, coordinatorEndpoint, logger) => {
            await reporting.bind(device.getEndpoint(1), coordinatorEndpoint, ["genOnOff"]);
            await reporting.bind(device.getEndpoint(2), coordinatorEndpoint, ["genOnOff"]);
            await reporting.bind(device.getEndpoint(3), coordinatorEndpoint, ["genOnOff"]);
            await reporting.bind(device.getEndpoint(4), coordinatorEndpoint, ["genOnOff"]);
            await reporting.bind(device.getEndpoint(5), coordinatorEndpoint, ["genOnOff"]);
            await reporting.bind(device.getEndpoint(6), coordinatorEndpoint, ["genOnOff"]);
            // Reports itself as battery which is not correct: https://github.com/Koenkk/zigbee2mqtt/issues/6190
            device.powerSource = "Mains (single phase)";
            device.save();
        },
    },
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE284_ms97nkyy"]),
        model: "QAT44Z6",
        vendor: "QA",
        description: "6 channel scene switch",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e.switch().withEndpoint("l1"),
            e.switch().withEndpoint("l2"),
            e.switch().withEndpoint("l3"),
            e.switch().withEndpoint("l4"),
            e.switch().withEndpoint("l5"),
            e.switch().withEndpoint("l6"),
            ...["l1", "l2", "l3", "l4", "l5", "l6"].map((endpoint) => switchModeExpose().withEndpoint(endpoint)),
            e.action([
                "scene_1",
                "scene_2",
                "scene_3",
                "scene_4",
                "scene_5",
                "scene_6",
                "switch_1_scene",
                "switch_2_scene",
                "switch_3_scene",
                "switch_4_scene",
                "switch_5_scene",
                "switch_6_scene",
            ]),
            // Backlight brightness control (0-99%)
            e.numeric("backlight_brightness", ea.ALL).withValueMin(0).withValueMax(99).withDescription("Backlight brightness (0-99)").withUnit("%"),
        ],
        meta: {
            multiEndpoint: true,
            tuyaDatapoints: [
                [24, "state_l1", tuya.valueConverter.onOff],
                [25, "state_l2", tuya.valueConverter.onOff],
                [26, "state_l3", tuya.valueConverter.onOff],
                [27, "state_l4", tuya.valueConverter.onOff],
                [28, "state_l5", tuya.valueConverter.onOff],
                [29, "state_l6", tuya.valueConverter.onOff],
                [7, "action", tuya.valueConverter.static("scene_1")],
                [8, "action", tuya.valueConverter.static("scene_2")],
                [9, "action", tuya.valueConverter.static("scene_3")],
                [10, "action", tuya.valueConverter.static("scene_4")],
                [11, "action", tuya.valueConverter.static("scene_5")],
                [12, "action", tuya.valueConverter.static("scene_6")],
                [1, "action", tuya.valueConverter.static("switch_1_scene")],
                [2, "action", tuya.valueConverter.static("switch_2_scene")],
                [3, "action", tuya.valueConverter.static("switch_3_scene")],
                [4, "action", tuya.valueConverter.static("switch_4_scene")],
                [5, "action", tuya.valueConverter.static("switch_5_scene")],
                [6, "action", tuya.valueConverter.static("switch_6_scene")],
                [18, "switch_mode_l1", switchMode],
                [19, "switch_mode_l2", switchMode],
                [20, "switch_mode_l3", switchMode],
                [21, "switch_mode_l4", switchMode],
                [22, "switch_mode_l5", switchMode],
                [23, "switch_mode_l6", switchMode],
                // Backlight brightness datapoint
                [101, "backlight_brightness", tuya.valueConverter.raw],
            ],
        },
        endpoint: (device) => {
            return {l1: 1, l2: 1, l3: 1, l4: 1, l5: 1, l6: 1};
        },
    },
    {
        fingerprint: tuya.fingerprint("TS110E", ["_TZ3210_hzdhb62z", "_TZ3210_v5yquxma"]),
        model: "QADZ1",
        vendor: "QA",
        description: "Dimmer 1 channel",
        extend: [m.light({powerOnBehavior: false, configureReporting: true, effect: false}), tuya.modernExtend.tuyaMagicPacket()],
        fromZigbee: [tuya.fz.power_on_behavior_1, tuya.fz.TS110E_switch_type, tuya.fz.TS110E, fz.on_off],
        toZigbee: [tuya.tz.TS110E_light_onoff_brightness, tuya.tz.power_on_behavior_1, tuya.tz.TS110E_options],
        exposes: [e.power_on_behavior(), tuya.exposes.switchType()],
    },
    {
        fingerprint: tuya.fingerprint("TS110E", ["_TZ3210_tkkb1ym8"]),
        model: "QADZ2",
        vendor: "QA",
        description: "Dimmer 2 channel",
        meta: {multiEndpoint: true},
        extend: [
            tuya.modernExtend.tuyaMagicPacket(),
            m.deviceEndpoints({endpoints: {l1: 1, l2: 2}}),
            m.light({endpointNames: ["l1", "l2"], powerOnBehavior: false, configureReporting: true, effect: false}),
        ],
        fromZigbee: [tuya.fz.power_on_behavior_1, tuya.fz.TS110E_switch_type, tuya.fz.TS110E, fz.on_off],
        toZigbee: [tuya.tz.TS110E_light_onoff_brightness, tuya.tz.power_on_behavior_1, tuya.tz.TS110E_options],
        exposes: [e.power_on_behavior(), tuya.exposes.switchType()],
    },
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE284_nthhgkd6"]),
        model: "QADZ4DIN",
        vendor: "QA",
        description: "4 channel dimmer module",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            tuya.exposes.lightBrightness().withMinBrightness().withEndpoint("l1"),
            tuya.exposes.lightBrightness().withMinBrightness().withEndpoint("l2"),
            tuya.exposes.lightBrightness().withMinBrightness().withEndpoint("l3"),
            tuya.exposes.lightBrightness().withMinBrightness().withEndpoint("l4"),
            e.enum("switch_type", ea.STATE_SET, ["momentary", "toggle"]).withDescription("Type of the switch").withCategory("config"),
            e.enum("dimming_speed", ea.STATE_SET, ["slow", "middle", "fast"]).withDescription("Dimming speed").withCategory("config"),
            e.enum("power_on_behavior", ea.STATE_SET, ["off", "on", "previous"]),
        ],
        endpoint: (device) => {
            return {l1: 1, l2: 1, l3: 1, l4: 1};
        },
        meta: {
            multiEndpoint: true,
            tuyaDatapoints: [
                [1, "state_l1", tuya.valueConverter.onOff, {skip: tuya.skip.stateOnAndBrightnessPresent}],
                [2, "brightness_l1", tuya.valueConverter.scale0_254to0_1000],
                [3, "min_brightness_l1", tuya.valueConverter.scale0_254to0_1000],
                [7, "state_l2", tuya.valueConverter.onOff, {skip: tuya.skip.stateOnAndBrightnessPresent}],
                [8, "brightness_l2", tuya.valueConverter.scale0_254to0_1000],
                [9, "min_brightness_l2", tuya.valueConverter.scale0_254to0_1000],
                [14, "power_on_behavior", tuya.valueConverter.powerOnBehaviorEnum],
                [15, "state_l3", tuya.valueConverter.onOff, {skip: tuya.skip.stateOnAndBrightnessPresent}],
                [16, "brightness_l3", tuya.valueConverter.scale0_254to0_1000],
                [17, "min_brightness_l3", tuya.valueConverter.scale0_254to0_1000],
                [101, "state_l4", tuya.valueConverter.onOff, {skip: tuya.skip.stateOnAndBrightnessPresent}],
                [102, "brightness_l4", tuya.valueConverter.scale0_254to0_1000],
                [103, "min_brightness_l4", tuya.valueConverter.scale0_254to0_1000],
                [105, "dimming_speed", tuya.valueConverterBasic.lookup({slow: new tuya.Enum(0), middle: new tuya.Enum(1), fast: new tuya.Enum(2)})],
                [106, "switch_type", tuya.valueConverter.switchType],
            ],
        },
    },
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE28C1000000_brx4eku5"]),
        model: "QADZ1LR",
        vendor: "QA",
        description: "1 channel long range dimmer module",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            tuya.exposes.lightBrightnessWithMinMax(),
            tuya.exposes.countdown(),
            e.enum("power_on_behavior", ea.STATE_SET, ["off", "on", "previous"]),
            e.enum("switch_type", ea.STATE_SET, ["toggle", "momentary"]).withDescription("Type of the external switch").withCategory("config"),
            e
                .numeric("dimming_time", ea.STATE_SET)
                .withUnit("s")
                .withValueMin(5)
                .withValueMax(15)
                .withDescription("Dimming transition time")
                .withCategory("config"),
        ],
        meta: {
            tuyaDatapoints: [
                [1, "state", tuya.valueConverter.onOff, {skip: tuya.skip.stateOnAndBrightnessPresent}],
                [2, "brightness", tuya.valueConverter.scale0_254to0_1000],
                [3, "min_brightness", tuya.valueConverter.scale0_254to0_1000],
                [5, "max_brightness", tuya.valueConverter.scale0_254to0_1000],
                [6, "countdown", tuya.valueConverter.countdown],
                [14, "power_on_behavior", tuya.valueConverter.powerOnBehaviorEnum],
                [101, "switch_type", tuya.valueConverterBasic.lookup({toggle: tuya.enum(0), momentary: tuya.enum(1)})],
                [102, "dimming_time", tuya.valueConverter.raw],
            ],
        },
    },
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE284_nzns7udm"]),
        model: "QAT42Z1B",
        vendor: "QA",
        description: "1 channel scene switch",
        extend: [tuya.modernExtend.tuyaBase({dp: true})],
        exposes: [
            e.switch(),
            switchModeExpose(),
            e.action(["scene_1", "switch_1_scene"]),
            e.numeric("backlight_brightness", ea.ALL).withValueMin(0).withValueMax(99).withDescription("Backlight brightness (0-99)").withUnit("%"),
        ],
        meta: {
            tuyaDatapoints: [
                [24, "state", tuya.valueConverter.onOff],
                [5, "action", tuya.valueConverter.static("scene_1")],
                [1, "action", tuya.valueConverter.static("switch_1_scene")],
                [18, "switch_mode", switchMode],
                [101, "backlight_brightness", tuya.valueConverter.raw],
            ],
        },
    },
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE284_1aqlsquf"]),
        model: "QAT42Z2B",
        vendor: "QA",
        description: "2 channel scene switch",
        extend: [tuya.modernExtend.tuyaBase({dp: true}), m.deviceEndpoints({endpoints: {l1: 1, l2: 1}})],
        exposes: [
            e.switch().withEndpoint("l1"),
            e.switch().withEndpoint("l2"),
            switchModeExpose().withEndpoint("l1"),
            switchModeExpose().withEndpoint("l2"),
            e.action(["scene_1", "scene_2", "switch_1_scene", "switch_2_scene"]),
            e.numeric("backlight_brightness", ea.ALL).withValueMin(0).withValueMax(99).withDescription("Backlight brightness (0-99)").withUnit("%"),
        ],
        meta: {
            tuyaDatapoints: [
                [24, "state_l1", tuya.valueConverter.onOff],
                [25, "state_l2", tuya.valueConverter.onOff],
                [5, "action", tuya.valueConverter.static("scene_1")],
                [6, "action", tuya.valueConverter.static("scene_2")],
                [1, "action", tuya.valueConverter.static("switch_1_scene")],
                [2, "action", tuya.valueConverter.static("switch_2_scene")],
                [18, "switch_mode_l1", switchMode],
                [19, "switch_mode_l2", switchMode],
                [101, "backlight_brightness", tuya.valueConverter.raw],
            ],
        },
    },
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE284_pgxndxp4"]),
        model: "QAT42Z3B",
        vendor: "QA",
        description: "3 channel scene switch",
        extend: [tuya.modernExtend.tuyaBase({dp: true}), m.deviceEndpoints({endpoints: {l1: 1, l2: 1, l3: 1}})],
        exposes: [
            e.switch().withEndpoint("l1"),
            e.switch().withEndpoint("l2"),
            e.switch().withEndpoint("l3"),
            switchModeExpose().withEndpoint("l1"),
            switchModeExpose().withEndpoint("l2"),
            switchModeExpose().withEndpoint("l3"),
            e.action(["scene_1", "scene_2", "scene_3", "switch_1_scene", "switch_2_scene", "switch_3_scene"]),
            e.numeric("backlight_brightness", ea.ALL).withValueMin(0).withValueMax(99).withDescription("Backlight brightness (0-99)").withUnit("%"),
        ],
        meta: {
            tuyaDatapoints: [
                [24, "state_l1", tuya.valueConverter.onOff],
                [25, "state_l2", tuya.valueConverter.onOff],
                [26, "state_l3", tuya.valueConverter.onOff],
                [5, "action", tuya.valueConverter.static("scene_1")],
                [6, "action", tuya.valueConverter.static("scene_2")],
                [7, "action", tuya.valueConverter.static("scene_3")],
                [1, "action", tuya.valueConverter.static("switch_1_scene")],
                [2, "action", tuya.valueConverter.static("switch_2_scene")],
                [3, "action", tuya.valueConverter.static("switch_3_scene")],
                [18, "switch_mode_l1", switchMode],
                [19, "switch_mode_l2", switchMode],
                [20, "switch_mode_l3", switchMode],
                [101, "backlight_brightness", tuya.valueConverter.raw],
            ],
        },
    },
    qaPremiumKeypad("QAT42Z1PLUS", "_TZE284_zuabtihj", 1),
    qaPremiumKeypad("QAT42Z2PLUS", "_TZE284_vusp1r3n", 2),
    qaPremiumKeypad("QAT42Z3PLUS", "_TZE284_bbr4v5zr", 3),
    qaPremiumKeypad("QAT44Z6PLUS", "_TZE284_syrqjxjk", 6),
    {
        fingerprint: tuya.fingerprint("TS0502B", ["_TZ3218_op6ztaju"]),
        model: "QAFZ200",
        vendor: "QA",
        description: "CCT light controller",
        extend: [tuya.modernExtend.tuyaLight({colorTemp: {range: [153, 500]}, effect: false, doNotDisturb: false})],
    },
    {
        fingerprint: tuya.fingerprint("TS011F", ["_TZ3218_kwht8j5m"]),
        model: "QASZP",
        vendor: "QA",
        description: "Power sensor",
        fromZigbee: [fz.electrical_measurement, fz.metering],
        extend: [tuya.modernExtend.tuyaBase({dp: true}), tuya.modernExtend.electricityMeasurementPoll()],
        exposes: [
            e.numeric("voltage", ea.STATE).withUnit("V").withDescription("Measured electrical potential value"),
            e.numeric("current", ea.STATE).withUnit("A").withDescription("Instantaneous measured electrical current"),
            e.numeric("power", ea.STATE).withUnit("W").withDescription("Instantaneous measured power"),
            e.numeric("energy", ea.STATE).withUnit("kWh").withDescription("Sum of consumed energy"),
            e
                .numeric("reactive_power_threshold", ea.STATE_SET)
                .withUnit("W")
                .withValueMin(3)
                .withValueMax(30)
                .withValueStep(0.1)
                .withDescription("Reactive power threshold. Switch turns on when real power exceeds this value"),
            e
                .numeric("max_effective_power", ea.STATE_SET)
                .withUnit("W")
                .withValueMin(0)
                .withValueMax(4800)
                .withDescription("Maximum effective power supported"),
            e.enum("status_report", ea.STATE_SET, ["ON", "OFF"]).withDescription("Enable threshold monitoring"),
            e.enum("switch_status", ea.STATE, ["ON", "OFF"]).withDescription("Switch status"),
        ],
        meta: {
            tuyaSendCommand: "sendData",
            tuyaDatapoints: [
                [17, "energy", tuya.valueConverter.divideBy1000],
                [18, "current", tuya.valueConverter.divideBy1000],
                [19, "power", tuya.valueConverter.divideBy10],
                [20, "voltage", tuya.valueConverter.divideBy10],
                [101, "reactive_power_threshold", tuya.valueConverter.divideBy10],
                [102, "max_effective_power", tuya.valueConverter.divideBy10],
                [104, "status_report", tuya.valueConverter.onOff],
                [105, "switch_status", tuya.valueConverter.onOff],
            ],
        },
    },
];
