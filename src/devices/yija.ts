import * as exposes from "../lib/exposes";
import * as tuya from "../lib/tuya";
import type {DefinitionWithExtend, Tuya} from "../lib/types";

// Device datapoint specification shared by YIJA: https://github.com/zhao00111/yija-zigbee2mqtt
// The device support and display workarounds are contributed with permission from YIJA.
const e = exposes.presets;
const ea = exposes.access;

const language = tuya.valueConverterBasic.lookup({
    English: tuya.enum(0),
    French: tuya.enum(1),
    Spain: tuya.enum(2),
    Portugal: tuya.enum(3),
    Russia: tuya.enum(4),
    Lithuania: tuya.enum(5),
});
const mode = tuya.valueConverterBasic.lookup({switch: tuya.enum(0), scene: tuya.enum(1), dimmer: tuya.enum(2), curtain: tuya.enum(3)});
const powerOnBehavior = tuya.valueConverterBasic.lookup({off: tuya.enum(0), on: tuya.enum(1), memory: tuya.enum(2)});
const sceneValue = tuya.valueConverterBasic.lookup({scene: tuya.enum(0)});
const groupValues = ["switch_1", "switch_2", "switch_3", "switch_4", "switch_5", "switch_6", "switch_7", "switch_8", "switch_9"];
const groupValue = tuya.valueConverterBasic.lookup({
    switch_1: tuya.enum(0),
    switch_2: tuya.enum(1),
    switch_3: tuya.enum(2),
    switch_4: tuya.enum(3),
    switch_5: tuya.enum(4),
    switch_6: tuya.enum(5),
    switch_7: tuya.enum(6),
    switch_8: tuya.enum(7),
    switch_9: tuya.enum(8),
});

function scene(action: string): Tuya.ValueConverterSingle {
    return {
        to: sceneValue.to,
        from: (value: number, _meta, _options, publish) => {
            if (value !== 0) throw new Error("Invalid scene value");
            publish?.({action});
            return "scene";
        },
    };
}

const sceneSwitch: Tuya.ValueConverterSingle = {
    to: groupValue.to,
    from: (value: number, _meta, _options, publish) => {
        if (!groupValues[value]) throw new Error("Invalid scene switch value");
        publish?.({action: `group_${value + 1}`});
        return groupValues[value];
    },
};

const displayName = {
    to: (value: string) => tuya.valueConverter.utf16BEHexString.to(value.normalize("NFC")),
    from: tuya.valueConverter.utf16BEHexString.from,
};
const writeOnlyName = {to: displayName.to};

const rawBinding = {
    to: (value: string) => {
        if (!/^(?:[0-9a-fA-F]{2})*$/.test(value)) throw new Error("Expected an even-length hexadecimal string");
        return Array.from(Buffer.from(value, "hex"));
    },
    from: (value: Buffer) => Buffer.from(value).toString("hex"),
};

// LCD-tested mapping for this multilingual firmware, not the generic M8 Pro map.
const weatherConditionMap = {
    sunny: 100,
    clear: 119,
    partly_cloudy: 129,
    cloudy: 142,
    overcast: 132,
    light_rain: 118,
    rain: 112,
    heavy_rain: 101,
    shower: 108,
    rainstorm: 107,
    storm: 143,
    light_snow: 104,
    snow: 105,
    moderate_snow: 131,
    heavy_snow: 124,
    sleet: 113,
    ice: 115,
    hail: 127,
    fog: 121,
    haze: 140,
    dust: 109,
    sand: 103,
};

function weatherTemperature(value: number): number {
    const temperature = Math.round(value);
    // This firmware ignores 0xFFFF (-1), but displays -1001 (0xFC17) as -001.
    return temperature === -1 ? -1001 : temperature;
}

export const definitions: DefinitionWithExtend[] = [
    {
        fingerprint: tuya.fingerprint("TS0601", ["_TZE284_fyo3jcz7"]),
        model: "YIJA-M8-Pro EN-fyo3jcz7",
        vendor: "YIJA",
        description: "Four-gang touchscreen switch with radar and weather display",
        extend: [
            tuya.modernExtend.tuyaWeatherForecast({
                numberOfForecastDays: 0,
                weatherConditionMap,
                temperatureTransform: weatherTemperature,
            }),
            tuya.modernExtend.tuyaBase({dp: true, queryOnConfigure: true, queryOnDeviceAnnounce: true, timeStart: "1970", forceTimeUpdates: true}),
        ],
        endpoint: () => ({l1: 1, l2: 1, l3: 1, l4: 1}),
        exposes: [
            e.enum("scene_1", ea.STATE_SET, ["scene"]).withDescription("Scene 1"),
            e.enum("scene_2", ea.STATE_SET, ["scene"]).withDescription("Scene 2"),
            e.enum("scene_3", ea.STATE_SET, ["scene"]).withDescription("Scene 3"),
            e.enum("scene_4", ea.STATE_SET, ["scene"]).withDescription("Scene 4"),
            e
                .numeric("countdown_1", ea.STATE_SET)
                .withUnit("s")
                .withValueMin(0)
                .withValueMax(43200)
                .withValueStep(1)
                .withDescription("Switch 1 countdown"),
            e
                .numeric("countdown_2", ea.STATE_SET)
                .withUnit("s")
                .withValueMin(0)
                .withValueMax(43200)
                .withValueStep(1)
                .withDescription("Switch 2 countdown"),
            e
                .numeric("countdown_3", ea.STATE_SET)
                .withUnit("s")
                .withValueMin(0)
                .withValueMax(43200)
                .withValueStep(1)
                .withDescription("Switch 3 countdown"),
            e
                .numeric("countdown_4", ea.STATE_SET)
                .withUnit("s")
                .withValueMin(0)
                .withValueMax(43200)
                .withValueStep(1)
                .withDescription("Switch 4 countdown"),
            e.enum("language", ea.STATE_SET, ["English", "French", "Spain", "Portugal", "Russia", "Lithuania"]).withDescription("Language settings"),
            e.binary("time_display", ea.STATE_SET, "ON", "OFF").withDescription("Time display switch"),
            e.text("scene_id_group_id", ea.STATE_SET).withDescription("Standard scene"),
            e.enum("mode", ea.STATE_SET, ["switch", "scene", "dimmer", "curtain"]).withEndpoint("l1").withDescription("Mode 1"),
            e.enum("mode", ea.STATE_SET, ["switch", "scene", "dimmer", "curtain"]).withEndpoint("l2").withDescription("Mode 2"),
            e.enum("mode", ea.STATE_SET, ["switch", "scene", "dimmer", "curtain"]).withEndpoint("l3").withDescription("Mode 3"),
            e.enum("mode", ea.STATE_SET, ["switch", "scene", "dimmer", "curtain"]).withEndpoint("l4").withDescription("Mode 4"),
            e.switch().withEndpoint("l1").setAccess("state", ea.STATE_SET),
            e.switch().withEndpoint("l2").setAccess("state", ea.STATE_SET),
            e.switch().withEndpoint("l3").setAccess("state", ea.STATE_SET),
            e.switch().withEndpoint("l4").setAccess("state", ea.STATE_SET),
            e.enum("power_on_behavior_all", ea.STATE_SET, ["off", "on", "memory"]).withDescription("Power-on behavior"),
            e.enum("power_on_behavior", ea.STATE_SET, ["off", "on", "memory"]).withEndpoint("l1").withDescription("Switch 1 power-on behavior"),
            e.enum("power_on_behavior", ea.STATE_SET, ["off", "on", "memory"]).withEndpoint("l2").withDescription("Switch 2 power-on behavior"),
            e.enum("power_on_behavior", ea.STATE_SET, ["off", "on", "memory"]).withEndpoint("l3").withDescription("Switch 3 power-on behavior"),
            e.enum("power_on_behavior", ea.STATE_SET, ["off", "on", "memory"]).withEndpoint("l4").withDescription("Switch 4 power-on behavior"),
            e.binary("backlight", ea.STATE_SET, "ON", "OFF").withDescription("Backlight switch 1"),
            e
                .enum("scene_switch", ea.STATE_SET, [
                    "switch_1",
                    "switch_2",
                    "switch_3",
                    "switch_4",
                    "switch_5",
                    "switch_6",
                    "switch_7",
                    "switch_8",
                    "switch_9",
                ])
                .withDescription("Button"),
            e.text("name", ea.SET).withEndpoint("l1").withDescription("Switch 1 name"),
            e.text("name", ea.SET).withEndpoint("l2").withDescription("Switch 2 name"),
            e.text("name", ea.SET).withEndpoint("l3").withDescription("Switch 3 name"),
            e.text("name", ea.SET).withEndpoint("l4").withDescription("Switch 4 name"),
            e.text("scene_name", ea.SET).withEndpoint("l1").withDescription("Scene 1 name"),
            e.text("scene_name", ea.SET).withEndpoint("l2").withDescription("Scene 2 name"),
            e.text("scene_name", ea.SET).withEndpoint("l3").withDescription("Scene 3 name"),
            e.text("scene_name", ea.SET).withEndpoint("l4").withDescription("Scene 4 name"),
            e.text("light_name", ea.STATE_SET).withEndpoint("l1").withDescription("Dimmer 1 name"),
            e.text("light_name", ea.STATE_SET).withEndpoint("l2").withDescription("Dimmer 2 name"),
            e.text("light_name", ea.STATE_SET).withEndpoint("l3").withDescription("Dimmer 3 name"),
            e.text("light_name", ea.STATE_SET).withEndpoint("l4").withDescription("Dimmer 4 name"),
            e.text("curtain_name", ea.STATE_SET).withEndpoint("l1").withDescription("Curtain 1 name"),
            e.text("curtain_name", ea.STATE_SET).withEndpoint("l2").withDescription("Curtain 2 name"),
            e.text("curtain_name", ea.STATE_SET).withEndpoint("l3").withDescription("Curtain 3 name"),
            e.text("curtain_name", ea.STATE_SET).withEndpoint("l4").withDescription("Curtain 4 name"),
            e.binary("curtain_switch", ea.STATE_SET, "ON", "OFF").withEndpoint("l1").withDescription("Curtain 1"),
            e.binary("curtain_switch", ea.STATE_SET, "ON", "OFF").withEndpoint("l2").withDescription("Curtain 2"),
            e.binary("curtain_switch", ea.STATE_SET, "ON", "OFF").withEndpoint("l3").withDescription("Curtain 3"),
            e.binary("curtain_switch", ea.STATE_SET, "ON", "OFF").withEndpoint("l4").withDescription("Curtain 4"),
            e.binary("light_switch", ea.STATE_SET, "ON", "OFF").withEndpoint("l1").withDescription("Dimmer 1"),
            e.binary("light_switch", ea.STATE_SET, "ON", "OFF").withEndpoint("l2").withDescription("Dimmer 2"),
            e.binary("light_switch", ea.STATE_SET, "ON", "OFF").withEndpoint("l3").withDescription("Dimmer 3"),
            e.binary("light_switch", ea.STATE_SET, "ON", "OFF").withEndpoint("l4").withDescription("Dimmer 4"),
            e.binary("radar", ea.STATE_SET, "ON", "OFF").withDescription("Radar switch"),
            e.action([
                "scene_1",
                "scene_2",
                "scene_3",
                "scene_4",
                "group_1",
                "group_2",
                "group_3",
                "group_4",
                "group_5",
                "group_6",
                "group_7",
                "group_8",
                "group_9",
            ]),
            e
                .numeric("temperature_0", ea.STATE_SET)
                .withValueMin(-65)
                .withValueMax(99)
                .withValueStep(1)
                .withUnit("°C")
                .withDescription("Current temperature"),
            e.enum("condition_0", ea.STATE_SET, Object.keys(weatherConditionMap)).withDescription("Current weather condition"),
        ],
        meta: {
            multiEndpoint: true,
            tuyaDatapoints: [
                [1, "scene_1", scene("scene_1"), {optimistic: false}],
                [2, "scene_2", scene("scene_2"), {optimistic: false}],
                [3, "scene_3", scene("scene_3"), {optimistic: false}],
                [4, "scene_4", scene("scene_4"), {optimistic: false}],
                [7, "countdown_1", tuya.valueConverter.countdown, {optimistic: false}],
                [8, "countdown_2", tuya.valueConverter.countdown, {optimistic: false}],
                [9, "countdown_3", tuya.valueConverter.countdown, {optimistic: false}],
                [10, "countdown_4", tuya.valueConverter.countdown, {optimistic: false}],
                [15, "language", language, {optimistic: false}],
                [16, "time_display", tuya.valueConverter.onOff, {optimistic: false}],
                [17, "scene_id_group_id", rawBinding, {optimistic: false}],
                [18, "mode_l1", mode, {optimistic: false}],
                [19, "mode_l2", mode, {optimistic: false}],
                [20, "mode_l3", mode, {optimistic: false}],
                [21, "mode_l4", mode, {optimistic: false}],
                [24, "state_l1", tuya.valueConverter.onOff, {optimistic: false}],
                [25, "state_l2", tuya.valueConverter.onOff, {optimistic: false}],
                [26, "state_l3", tuya.valueConverter.onOff, {optimistic: false}],
                [27, "state_l4", tuya.valueConverter.onOff, {optimistic: false}],
                [38, "power_on_behavior_all", powerOnBehavior, {optimistic: false}],
                [39, "power_on_behavior_l1", powerOnBehavior, {optimistic: false}],
                [40, "power_on_behavior_l2", powerOnBehavior, {optimistic: false}],
                [41, "power_on_behavior_l3", powerOnBehavior, {optimistic: false}],
                [42, "power_on_behavior_l4", powerOnBehavior, {optimistic: false}],
                [101, "backlight", tuya.valueConverter.onOff, {optimistic: false}],
                [102, "scene_switch", sceneSwitch, {optimistic: false}],
                [103, "name_l1", writeOnlyName, {optimistic: false}],
                [104, "name_l2", writeOnlyName, {optimistic: false}],
                [105, "name_l3", writeOnlyName, {optimistic: false}],
                [106, "name_l4", writeOnlyName, {optimistic: false}],
                [107, "scene_name_l1", writeOnlyName, {optimistic: false}],
                [108, "scene_name_l2", writeOnlyName, {optimistic: false}],
                [109, "scene_name_l3", writeOnlyName, {optimistic: false}],
                [110, "scene_name_l4", writeOnlyName, {optimistic: false}],
                [111, "light_name_l1", displayName, {optimistic: false}],
                [112, "light_name_l2", displayName, {optimistic: false}],
                [113, "light_name_l3", displayName, {optimistic: false}],
                [114, "light_name_l4", displayName, {optimistic: false}],
                [115, "curtain_name_l1", displayName, {optimistic: false}],
                [116, "curtain_name_l2", displayName, {optimistic: false}],
                [117, "curtain_name_l3", displayName, {optimistic: false}],
                [118, "curtain_name_l4", displayName, {optimistic: false}],
                [119, "curtain_switch_l1", tuya.valueConverter.onOff, {optimistic: false}],
                [120, "curtain_switch_l2", tuya.valueConverter.onOff, {optimistic: false}],
                [121, "curtain_switch_l3", tuya.valueConverter.onOff, {optimistic: false}],
                [122, "curtain_switch_l4", tuya.valueConverter.onOff, {optimistic: false}],
                [123, "light_switch_l1", tuya.valueConverter.onOff, {optimistic: false}],
                [124, "light_switch_l2", tuya.valueConverter.onOff, {optimistic: false}],
                [125, "light_switch_l3", tuya.valueConverter.onOff, {optimistic: false}],
                [126, "light_switch_l4", tuya.valueConverter.onOff, {optimistic: false}],
                [128, "radar", tuya.valueConverter.onOff, {optimistic: false}],
            ],
        },
    },
];
