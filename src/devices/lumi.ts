import {Zcl} from "zigbee-herdsman";
import * as fz from "../converters/fromZigbee";
import * as tz from "../converters/toZigbee";
import {ColorHSV, ColorRGB} from "../lib/color";
import * as exposes from "../lib/exposes";
import {logger} from "../lib/logger";
import type {ManuSpecificLumi} from "../lib/lumi";
import * as lumi from "../lib/lumi";
import * as m from "../lib/modernExtend";
import * as reporting from "../lib/reporting";
import type {DefinitionWithExtend, Fz, KeyValueAny, ModernExtend, Tz, Zh} from "../lib/types";
import * as utils from "../lib/utils";
import {assertNumber, sleep} from "../lib/utils";

const e = exposes.presets;
const ea = exposes.access;

interface LumiLightCluster {
    attributes: {musicSync: number; musicSyncEffect: number; musicSyncSensitivity: number};
    commands: {recallScene: {sceneId: number}; setScene: {scene: Buffer}};
    commandResponses: never;
}

// Effects of the string lights, by what they look like (Aqara publishes no names). Ids 4 and 14 do not exist.
const lumiLightEffects: {[name: string]: number} = {
    breathing: 1,
    twinkle: 2,
    rainbow_fade: 3,
    color_fade: 5,
    segment_fade: 6,
    wave: 7,
    running_wave: 8,
    hard_switch: 9,
    marquee: 10,
    marquee_2: 11,
    marquee_fast: 12,
    marquee_reverse: 13,
    alternating_dim: 15,
    color_wipe: 16,
    comet: 17,
    comet_reverse: 18,
    fill: 19,
};

const cborUint = (n: number) => (n < 24 ? [n] : n < 0x100 ? [0x18, n] : [0x1a, (n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]);

// Accepts "#rrggbb", {r, g, b} (0-255), {hue, saturation} or {x, y}. sRGB primaries (not the Wide RGB of
// ColorRGB.toXY), which match the colours of the Aqara app on these lights. Returns one CBOR color entry {9?: 1, 4: xy}.
const lumiLightColor = (color: unknown, withWidth: boolean): number[] => {
    let xy: [number, number];
    const c = color as {[k: string]: number};
    if (utils.isObject(color) && "x" in color) {
        xy = [c.x, c.y];
    } else {
        let rgb: ColorRGB;
        if (typeof color === "string" && /^#?[0-9a-f]{6}$/i.test(color.trim())) rgb = ColorRGB.fromHex(color.trim());
        else if (utils.isObject(color) && "r" in color) rgb = new ColorRGB(c.r / 255, c.g / 255, c.b / 255);
        else if (utils.isObject(color) && "hue" in color) rgb = new ColorHSV(c.hue, c.saturation ?? 100, 100).toRGB();
        else throw new Error(`Invalid color: ${JSON.stringify(color)} (use #rrggbb)`);
        const {red: r, green: g, blue: b} = rgb.gammaCorrected();
        const [X, Y, Z] = [
            r * 0.4124564 + g * 0.3575761 + b * 0.1804375,
            r * 0.2126729 + g * 0.7151522 + b * 0.072175,
            r * 0.0193339 + g * 0.119192 + b * 0.9503041,
        ];
        if (X + Y + Z === 0) throw new Error("Black cannot be shown; leave the color out instead");
        xy = [X / (X + Y + Z), Y / (X + Y + Z)];
    }
    const [x, y] = xy.map((v) => Math.round(v * 0xffff));
    return [withWidth ? 0xa2 : 0xa1, ...(withWidth ? [0x09, 0x01] : []), 0x04, 0x1a, x >> 8, x & 0xff, y >> 8, y & 0xff];
};

// A scene for command 0x0A: 01 00 + a CBOR map. It must fit in one unfragmented frame (~70 bytes).
const lumiLightSceneBuffer = (header: number[], colorsKey: number, colors: unknown, withWidth: boolean): Buffer => {
    if (!Array.isArray(colors) || colors.length < 1 || colors.length > 23) throw new Error("colors must be an array of 1-23 colors");
    const scene = Buffer.from([...header, colorsKey, 0x80 + colors.length, ...colors.flatMap((c) => lumiLightColor(c, withWidth))]);
    if (scene.length > 70) throw new Error(`Scene too large for one Zigbee frame (${scene.length} > 70 bytes): use fewer colors`);
    return scene;
};

const lumiLightEncode = {
    /** `stretch` spreads the colors over the string, `gradient` blends them, `repeat` gives each bulb one color. */
    static: (mode: string, colors: unknown): Buffer => {
        if (!["repeat", "stretch", "gradient"].includes(mode)) throw new Error("mode must be repeat, stretch or gradient");
        const n = Array.isArray(colors) ? colors.length : 0;
        const repeat = mode === "repeat";
        const head = [
            0x01,
            0x00,
            repeat ? 0xa4 : 0xa5,
            0x00,
            0x03,
            0x01,
            repeat ? 1 : 2,
            ...(repeat ? [] : [0x0e, mode === "gradient" ? 0xf5 : 0xf4]),
        ];
        return lumiLightSceneBuffer([...head, 0x0f, ...cborUint(n)], 0x10, colors, repeat);
    },
    /** An effect name or id, speed 1-100 and the colors it cycles through. */
    effect: (effect: unknown, speed: unknown, colors: unknown): Buffer => {
        const id = typeof effect === "string" && effect in lumiLightEffects ? lumiLightEffects[effect] : Number(effect);
        if (!(id >= 1 && id <= 19)) throw new Error(`effect must be 1-19 or one of: ${Object.keys(lumiLightEffects).join(", ")}`);
        const s = Number(speed ?? 50);
        if (!(s >= 1 && s <= 100)) throw new Error("speed must be 1-100");
        const n = Array.isArray(colors) ? colors.length : 0;
        return lumiLightSceneBuffer(
            [0x01, 0x00, 0xa5, 0x00, 0x01, 0x07, ...cborUint(id), 0x08, ...cborUint(s), 0x13, ...cborUint(n)],
            0x14,
            colors,
            false,
        );
    },
};

const lumiLightOptions = {manufacturerCode: lumi.manufacturerCode, disableDefaultResponse: true};

// Recalling or sending a scene switches music sync off. A scene sent with 0x0A also resets the light to full brightness,
// so the previous brightness is set again.
const lumiLightSend = async (endpoint: Zh.Endpoint, meta: Tz.Meta, command: "recallScene" | "setScene", payload: KeyValueAny) => {
    if (meta.state?.music_sync === "ON") {
        await endpoint.write<"manuSpecificLumiLight", LumiLightCluster>(
            "manuSpecificLumiLight",
            {musicSync: 0},
            {manufacturerCode: lumi.manufacturerCode},
        );
    }
    await endpoint.command<"manuSpecificLumiLight", typeof command, LumiLightCluster>(
        "manuSpecificLumiLight",
        command,
        payload as never,
        lumiLightOptions,
    );
    const brightness = Number(meta.state?.brightness);
    if (command === "setScene" && brightness >= 1) {
        await sleep(300);
        await endpoint.command(
            "genLevelCtrl",
            "moveToLevel",
            {level: Math.min(254, Math.round(brightness)), transtime: 0, optionsMask: 0, optionsOverride: 0},
            {disableDefaultResponse: true},
        );
    }
    return {music_sync: "OFF", state: "ON"};
};

const lumiLightParse = (value: unknown, key: string): KeyValueAny => {
    const input = typeof value === "string" ? JSON.parse(value) : value;
    const args = Array.isArray(input) ? {colors: input} : input;
    if (!utils.isObject(args)) throw new Error(`${key} must be a JSON object`);
    return args;
};

const LUMI_LIGHT_PATTERN_COLORS = 8;

const lumiLightPatternExpose = () => {
    const pattern = e
        .composite("pattern", "pattern", ea.STATE_SET)
        .withDescription("Own pattern: a layout or an effect, and the first `colors` of the color pickers")
        .withFeature(e.enum("mode", ea.STATE_SET, ["stretch", "gradient", "repeat"]).withDescription("Layout when effect is none"))
        .withFeature(e.enum("effect", ea.STATE_SET, ["none", ...Object.keys(lumiLightEffects)]).withDescription("Effect (none = static)"))
        .withFeature(e.numeric("speed", ea.STATE_SET).withValueMin(1).withValueMax(100).withDescription("Effect speed"))
        .withFeature(
            e.numeric("colors", ea.STATE_SET).withValueMin(1).withValueMax(LUMI_LIGHT_PATTERN_COLORS).withDescription("Number of colors used"),
        );
    for (let i = 1; i <= LUMI_LIGHT_PATTERN_COLORS; i++) {
        pattern.withFeature(
            e
                .composite("color_hs", `color_${i}`, ea.STATE_SET)
                .withFeature(e.numeric("hue", ea.STATE_SET))
                .withFeature(e.numeric("saturation", ea.STATE_SET)),
        );
    }
    return pattern;
};

// Aqara lights with built-in scenes, own colour patterns and music sync on cluster 0xFC0F (string lights)
const lumiLightScene = (): ModernExtend[] => [
    m.deviceAddCustomCluster("manuSpecificLumiLight", {
        name: "manuSpecificLumiLight",
        ID: 0xfc0f,
        manufacturerCode: lumi.manufacturerCode,
        attributes: {
            musicSync: {name: "musicSync", ID: 0x0013, type: Zcl.DataType.BOOLEAN, write: true},
            musicSyncEffect: {name: "musicSyncEffect", ID: 0x0015, type: Zcl.DataType.ENUM8, write: true, max: 0xff},
            musicSyncSensitivity: {name: "musicSyncSensitivity", ID: 0x0016, type: Zcl.DataType.UINT8, write: true, max: 0xff},
        },
        commands: {
            recallScene: {name: "recallScene", ID: 0x00, parameters: [{name: "sceneId", type: Zcl.DataType.UINT8}]},
            setScene: {name: "setScene", ID: 0x0a, parameters: [{name: "scene", type: Zcl.DataType.LONG_OCTET_STR}]},
        },
        commandsResponse: {},
    }),
    {
        isModernExtend: true,
        toZigbee: [
            {
                key: ["scene"],
                convertSet: async (entity, key, value, meta) => {
                    utils.assertNumber(value, key);
                    return {state: {scene: value, ...(await lumiLightSend(meta.device.getEndpoint(1), meta, "recallScene", {sceneId: value}))}};
                },
            },
            {
                key: ["custom_scene", "custom_effect"],
                convertSet: async (entity, key, value, meta) => {
                    const args = lumiLightParse(value, key);
                    const scene =
                        key === "custom_scene"
                            ? lumiLightEncode.static(args.mode ?? "stretch", args.colors)
                            : lumiLightEncode.effect(args.effect, args.speed, args.colors);
                    const state = await lumiLightSend(meta.device.getEndpoint(1), meta, "setScene", {scene});
                    return {state: {[key]: typeof value === "string" ? value : JSON.stringify(value), ...state}};
                },
            },
            {
                key: ["pattern"],
                convertSet: async (entity, key, value, meta) => {
                    const pattern: KeyValueAny = {
                        mode: "stretch",
                        effect: "none",
                        speed: 50,
                        colors: 3,
                        ...(meta.state?.pattern as KeyValueAny),
                        ...lumiLightParse(value, key),
                    };
                    const colors = Array.from({length: pattern.colors}, (_, i) => pattern[`color_${i + 1}`]).filter((c) => c != null);
                    if (colors.length === 0) return {state: {pattern}};
                    const scene =
                        pattern.effect === "none"
                            ? lumiLightEncode.static(pattern.mode, colors)
                            : lumiLightEncode.effect(pattern.effect, pattern.speed, colors);
                    const state = await lumiLightSend(meta.device.getEndpoint(1), meta, "setScene", {scene});
                    return {state: {pattern, ...state}};
                },
            },
        ],
        exposes: [
            e.numeric("scene", ea.SET).withValueMin(0).withValueMax(255).withDescription("Recall a built-in scene"),
            e
                .text("custom_scene", ea.SET)
                .withDescription(
                    'Static colors as JSON, e.g. {"mode":"stretch","colors":["#ff0000","#00ff00"]}. Modes: stretch (spread ' +
                        "evenly, max 8), gradient (same, blended), repeat (one color per bulb, repeated, max 6)",
                ),
            e
                .text("custom_effect", ea.SET)
                .withDescription(
                    `Effect as JSON, e.g. {"effect":"comet","speed":50,"colors":["#ff0000","#0000ff"]}. Effects: ${Object.keys(lumiLightEffects).join(", ")}; speed 1-100; max 8 colors`,
                ),
            lumiLightPatternExpose(),
        ],
    },
    m.binary<"manuSpecificLumiLight", LumiLightCluster>({
        name: "music_sync",
        cluster: "manuSpecificLumiLight",
        attribute: "musicSync",
        valueOn: ["ON", 1],
        valueOff: ["OFF", 0],
        description: "Music sync using the built-in microphone",
        zigbeeCommandOptions: {manufacturerCode: lumi.manufacturerCode},
        reporting: false,
    }),
    m.enumLookup<"manuSpecificLumiLight", LumiLightCluster>({
        name: "music_sync_effect",
        cluster: "manuSpecificLumiLight",
        attribute: "musicSyncEffect",
        lookup: {stretch: 1, pulse: 2, dash: 3, flash: 4},
        description: "Music sync effect",
        zigbeeCommandOptions: {manufacturerCode: lumi.manufacturerCode},
        reporting: false,
    }),
    m.numeric<"manuSpecificLumiLight", LumiLightCluster>({
        name: "music_sync_sensitivity",
        cluster: "manuSpecificLumiLight",
        attribute: "musicSyncSensitivity",
        valueMin: 0,
        valueMax: 100,
        unit: "%",
        description: "Music sync microphone sensitivity",
        zigbeeCommandOptions: {manufacturerCode: lumi.manufacturerCode},
        reporting: false,
    }),
];

const lumiLightCborUint = (major: number, value: number): number[] => {
    if (value < 24) return [(major << 5) | value];
    if (value < 0x100) return [(major << 5) | 24, value];
    if (value < 0x10000) return [(major << 5) | 25, value >> 8, value & 0xff];
    return [(major << 5) | 26, (value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];
};

// Zone colors on cluster 0xFC0F (command 0x0A): 01 00 | CBOR {0: 3, 1: 4, 15: run count, 16: [runs]}.
// Runs go from the top zone down, each {4: x16 << 16 | y16, 9: zone count}, or {9: zone count} for zones that are off.
const lumiLightSegments = (zoneCount: number): ModernExtend => ({
    isModernExtend: true,
    toZigbee: [
        {
            key: ["segment_colors"],
            convertSet: async (entity, key, value) => {
                if (!Array.isArray(value) || value.length === 0) throw new Error("segment_colors must be a non-empty array");
                const zones: (number | undefined)[] = new Array(zoneCount + 1).fill(undefined);
                for (const item of value) {
                    const segment = Number(item?.segment);
                    if (!Number.isInteger(segment) || segment < 1 || segment > zoneCount) {
                        throw new Error(`Invalid segment: ${item?.segment}. Must be 1-${zoneCount}`);
                    }
                    const {r, g, b} = item.color ?? {};
                    if ([r, g, b].some((v) => typeof v !== "number" || v < 0 || v > 255)) {
                        throw new Error(`Invalid color for segment ${segment}. Expected {r, g, b} with values 0-255`);
                    }
                    if (r + g + b > 0) {
                        const xy = lumi.lumiRgbToXY(r, g, b);
                        zones[segment] = ((Math.round(xy.x * 0xffff) << 16) | Math.round(xy.y * 0xffff)) >>> 0;
                    } else {
                        zones[segment] = undefined;
                    }
                }
                const runs: {xy: number | undefined; count: number}[] = [];
                for (let zone = zoneCount; zone >= 1; zone--) {
                    const last = runs[runs.length - 1];
                    if (last && last.xy === zones[zone]) last.count++;
                    else runs.push({xy: zones[zone], count: 1});
                }
                // 01 00, then CBOR map(4) {0: 3, 1: 4, 15: <run count>, 16: [<runs>]}
                const header = [0x01, 0x00, 0xa4, 0x00, 0x03, 0x01, 0x04, 0x0f];
                const body = [...header, ...lumiLightCborUint(0, runs.length), 0x10, ...lumiLightCborUint(4, runs.length)];
                for (const run of runs) {
                    if (run.xy === undefined) body.push(0xa1, 0x09, ...lumiLightCborUint(0, run.count));
                    else body.push(0xa2, 0x04, ...lumiLightCborUint(0, run.xy), 0x09, ...lumiLightCborUint(0, run.count));
                }
                await entity.command<"manuSpecificLumiLight", "setScene", LumiLightCluster>(
                    "manuSpecificLumiLight",
                    "setScene",
                    {scene: Buffer.from(body)},
                    {manufacturerCode: lumi.manufacturerCode, disableDefaultResponse: true},
                );
                return {state: {segment_colors: value}};
            },
        },
    ],
    exposes: [
        e
            .list(
                "segment_colors",
                ea.SET,
                e
                    .composite("segment_color", "segment_color", ea.SET)
                    .withFeature(
                        e.numeric("segment", ea.SET).withValueMin(1).withValueMax(zoneCount).withDescription("Segment number (1 is the bottom)"),
                    )
                    .withFeature(
                        e
                            .composite("color", "color", ea.SET)
                            .withFeature(e.numeric("r", ea.SET).withValueMin(0).withValueMax(255).withDescription("Red (0-255)"))
                            .withFeature(e.numeric("g", ea.SET).withValueMin(0).withValueMax(255).withDescription("Green (0-255)"))
                            .withFeature(e.numeric("b", ea.SET).withValueMin(0).withValueMax(255).withDescription("Blue (0-255)"))
                            .withDescription("RGB color object"),
                    ),
            )
            .withDescription("Set individual segment colors; segments that are not listed are switched off.")
            .withCategory("config"),
    ],
});

const {
    lumiAction,
    lumiOperationMode,
    lumiPowerOnBehavior,
    lumiZigbeeOTA,
    lumiSwitchType,
    lumiAirQuality,
    lumiVoc,
    lumiDisplayUnit,
    lumiLight,
    lumiOutageCountRestoreBindReporting,
    lumiElectricityMeter,
    lumiPower,
    lumiOverloadProtection,
    lumiLedIndicator,
    lumiButtonLock,
    lumiChildLock,
    lumiMotorSpeed,
    lumiCurtainSpeed,
    lumiCurtainManualOpenClose,
    lumiCurtainAdaptivePullingSpeed,
    lumiCurtainManualStop,
    lumiCurtainReverse,
    lumiCurtainStatus,
    lumiCurtainLastManualOperation,
    lumiCurtainPosition,
    lumiCurtainTraverseTime,
    lumiCurtainCalibrationStatus,
    lumiCurtainCalibrated,
    lumiCurtainIdentifyBeep,
    lumiOnOff,
    lumiLedDisabledNight,
    lumiFlipIndicatorLight,
    lumiIndicatorLight,
    lumiPreventReset,
    lumiAqaraH2EuShutterSwitchAction,
    lumiClickMode,
    lumiSlider,
    lumiSetEventMode,
    lumiSwitchMode,
    lumiVibration,
    lumiReportInterval,
    lumiSensitivityAdjustment,
    lumiKnobRotation,
    lumiCommandMode,
    lumiBattery,
    lumiLockRelay,
    lumiMultiClick,
    lumiPreventLeave,
    lumiDimmerOnLevel,
    lumiExternalSensor,
    w600ExternalTempSensor,
    w600Heartbeat,
    w600PresetTemperatureTable,
    w600Schedule,
    w600Thermostat,
    w600ValvePosition,
    w600WeeklySchedule,
    lumiBathroomHeaterT1,
    lumiReadPositionOnReport,
} = lumi.modernExtend;

const NS = "zhc:lumi";
const {manufacturerCode} = lumi;

const aqaraH2EuShutterSwitchEndpoints = {top_wireless_button: 3, bottom_wireless_button: 4} as const;
type AqaraH2EuShutterSwitchEndpointName = keyof typeof aqaraH2EuShutterSwitchEndpoints;
const aqaraH2EuShutterSwitchEndpointNames: AqaraH2EuShutterSwitchEndpointName[] = ["top_wireless_button", "bottom_wireless_button"];
const aqaraH2EuShutterSwitchMultiEndpointSkip = ["energy", "position", "state", "tilt"];
const aqaraH2EuShutterSwitchMultiClickAttribute = 0x0286;

async function configureAqaraH2EuShutterSwitch(device: Zh.Device, coordinatorEndpoint: Zh.Endpoint) {
    for (const endpointName of aqaraH2EuShutterSwitchEndpointNames) {
        const endpoint = device.getEndpoint(aqaraH2EuShutterSwitchEndpoints[endpointName]);
        await reporting.bind(endpoint, coordinatorEndpoint, ["manuSpecificLumi", "genMultistateInput"]);
        // Disable reporting for presentValue (max=0xFFFF = "shall not issue reports", ZCL).
        // Button presses are firmware-generated unsolicited reports and keep working;
        // an active reporting entry caused the hourly stale action replays.
        // https://github.com/Koenkk/zigbee2mqtt/issues/32059
        await endpoint.configureReporting("genMultistateInput", reporting.payload("presentValue", 0, 65535, 1));
        // Initialize Aqara's per-button multi-click setting on startup.
        await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [aqaraH2EuShutterSwitchMultiClickAttribute], {
            manufacturerCode,
        });
    }
}

async function ensureLumiIasEnrollment(endpoint: Zh.Endpoint, coordinatorEndpoint: Zh.Endpoint) {
    const coordinatorIeeeAddress = coordinatorEndpoint.deviceIeeeAddress;
    const isEnrolled = (state: {zoneState?: number; iasCieAddr?: string}) =>
        state.zoneState === 1 && state.iasCieAddr?.toLowerCase() === coordinatorIeeeAddress.toLowerCase();

    if (isEnrolled(await endpoint.read("ssIasZone", ["zoneState", "iasCieAddr"], {sendPolicy: "immediate"}))) {
        return;
    }

    await endpoint.write("ssIasZone", {iasCieAddr: coordinatorIeeeAddress}, {sendPolicy: "immediate"});
    await endpoint.command("ssIasZone", "enrollRsp", {enrollrspcode: 0, zoneid: 23}, {disableDefaultResponse: true, sendPolicy: "immediate"});
    await sleep(500);

    const state = await endpoint.read("ssIasZone", ["zoneState", "iasCieAddr"], {sendPolicy: "immediate"});
    if (!isEnrolled(state)) {
        throw new Error(`IAS enrollment failed; expected zoneState=1 and iasCieAddr=${coordinatorIeeeAddress}, got ${JSON.stringify(state)}`);
    }
}

function fp310DetectionRange(): ModernExtend {
    return {
        isModernExtend: true,
        exposes: [
            e
                .numeric("detection_range", ea.ALL)
                .withValueMin(0)
                .withValueMax(6)
                .withValueStep(0.25)
                .withUnit("m")
                .withDescription(
                    "Specifies the range that is being detected. Press the on-device button to wake the device up and refresh it's settings.",
                ),
        ],
        fromZigbee: [
            {
                cluster: "manuSpecificLumi",
                type: ["attributeReport", "readResponse"],
                convert: (model, msg, publish, options, meta) => {
                    if (msg.data["410"] && Buffer.isBuffer(msg.data["410"])) {
                        const buffer = msg.data["410"];
                        const mask = buffer[2] | (buffer[3] << 8) | (buffer[4] << 16);
                        let zones = 0;
                        let value = mask;
                        while (value > 0) {
                            zones++;
                            value >>= 1;
                        }
                        // 1 zone = 0.25m
                        const detection_range = zones * 0.25;

                        return {detection_range};
                    }
                },
            },
        ],
        toZigbee: [
            {
                key: ["detection_range"],
                convertSet: async (entity, key, value, meta) => {
                    assertNumber(value);
                    const distance = Math.max(0, Math.min(6, value));
                    const zones = Math.round(distance / 0.25);
                    const mask = zones === 0 ? 0 : (1 << zones) - 1;

                    const buffer = Buffer.from([0x00, 0x03, mask & 0xff, (mask >> 8) & 0xff, (mask >> 16) & 0xff]);

                    await entity.write<"manuSpecificLumi", ManuSpecificLumi>(
                        "manuSpecificLumi",
                        {410: {value: buffer, type: 0x41}},
                        {manufacturerCode: manufacturerCode},
                    );
                    return {
                        state: {detection_range: value},
                    };
                },
                convertGet: async (entity, key, meta) => {
                    const endpoint = meta.device.getEndpoint(1);
                    await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x019a], {manufacturerCode: manufacturerCode});
                },
            },
        ],
    };
}

type C4Side = "left" | "right";
type C4CoverCommand = "upOpen" | "downClose" | "stop";

const c4Aimed = new Map<string, number>();
const c4JustClosed = new Map<string, boolean>();
const c4Displayed = new Map<string, number>();
const c4Calibrating = new Map<string, boolean>();
const c4CalibrationEnds = new Map<string, {open: boolean; closed: boolean}>();

function c4EndpointId(side: C4Side): number {
    return side === "left" ? 2 : 3;
}

function c4SideFromEndpoint(endpointId: number): C4Side | undefined {
    if (endpointId === 2) return "left";
    if (endpointId === 3) return "right";
    return undefined;
}

function c4AimKey(device: Zh.Device, side: C4Side): string {
    return `${device.ieeeAddr}:${c4EndpointId(side)}`;
}

function c4Endpoint(device: Zh.Device, side: C4Side): Zh.Endpoint {
    const endpoint = device.getEndpoint(c4EndpointId(side));
    if (!endpoint) throw new Error(`DSKDJ11LM has no endpoint ${c4EndpointId(side)}`);
    return endpoint;
}

function c4Reversed(device: Zh.Device, side: C4Side): boolean {
    return side === "right" && !!device.meta?.reverse_right;
}

function c4SideFromCommand(key: string, meta: Tz.Meta): C4Side | undefined {
    if (meta.endpoint_name === "left" || meta.endpoint_name === "right") return meta.endpoint_name;
    const match = key.match(/_(left|right)$/);
    if (match?.[1] === "left" || match?.[1] === "right") return match[1];
    return undefined;
}

// Zigbee2MQTT adds the endpoint suffix when endpoint_name is set.
function c4Result(meta: Tz.Meta, side: C4Side, payload: KeyValueAny): Tz.ConvertSetResult {
    if (meta.endpoint_name) return {state: payload};
    const prefixed: KeyValueAny = {};
    for (const [name, value] of Object.entries(payload)) prefixed[`${name}_${side}`] = value;
    return {state: prefixed};
}

function c4WireCommand(side: C4Side, value: string, device: Zh.Device): C4CoverCommand | undefined {
    const commands: Record<string, C4CoverCommand> = {
        OPEN: "upOpen",
        CLOSE: "downClose",
        STOP: "stop",
        open: "upOpen",
        close: "downClose",
        stop: "stop",
    };
    let command = commands[value];
    if (c4Reversed(device, side) && command === "upOpen") command = "downClose";
    else if (c4Reversed(device, side) && command === "downClose") command = "upOpen";
    return command;
}

async function c4ReadPosition(device: Zh.Device, side: C4Side): Promise<void> {
    await c4Endpoint(device, side).read("closuresWindowCovering", ["currentPositionLiftPercentage"]);
}

function c4WatchPosition(device: Zh.Device, side: C4Side): void {
    const run = async () => {
        for (let i = 0; i < 8; i++) {
            await sleep(500);
            try {
                await c4ReadPosition(device, side);
            } catch {
                // The motor often ignores a position read while it is moving.
            }
        }
    };
    void run();
}

async function c4Command(device: Zh.Device, side: C4Side, value: string): Promise<void> {
    const command = c4WireCommand(side, value, device);
    if (!command) return;
    await c4Endpoint(device, side).command("closuresWindowCovering", command, {});
    const motion = value.toLowerCase();
    if (motion === "open") c4Aimed.set(c4AimKey(device, side), 100);
    if (motion === "close") c4Aimed.set(c4AimKey(device, side), 0);
    if (motion !== "stop") c4WatchPosition(device, side);
}

async function c4Position(device: Zh.Device, side: C4Side, value: unknown): Promise<void> {
    const endpoint = c4Endpoint(device, side);
    const ui = Math.max(0, Math.min(100, Number(value)));
    // A position percentage from the closed stop runs the reversed motor past that limit.
    if (c4Reversed(device, side)) {
        const key = c4AimKey(device, side);
        const reported = c4Displayed.get(key);
        const current = reported !== undefined ? reported : c4Aimed.has(key) ? c4Aimed.get(key) : 0;
        // 0 and 100 have to run to the calibrated stop. A timed move stops early, then the
        // next request for that end is skipped while the panel is still part way.
        if (ui === 0) {
            await c4Command(device, side, "CLOSE");
            c4JustClosed.set(key, true);
            return;
        }
        if (ui === 100) {
            await c4Command(device, side, "OPEN");
            c4JustClosed.set(key, false);
            return;
        }
        if (current !== undefined && Math.abs(ui - current) < 1) return;
        if (c4JustClosed.get(key)) {
            if (current !== undefined && ui <= current) return;
            const command = c4WireCommand(side, "OPEN", device);
            if (!command) return;
            await endpoint.command("closuresWindowCovering", command, {});
            await sleep(1500);
            await endpoint.command("closuresWindowCovering", "stop", {});
            c4JustClosed.set(key, false);
            c4WatchPosition(device, side);
            return;
        }
        const opening = current === undefined || ui > current;
        if (!opening && (current ?? 0) <= 0) return;
        const command = c4WireCommand(side, opening ? "OPEN" : "CLOSE", device);
        if (!command) return;
        const ms = Math.min(4000, Math.max(1000, Math.abs(ui - (current ?? 0)) * 40));
        await endpoint.command("closuresWindowCovering", command, {});
        await sleep(ms);
        await endpoint.command("closuresWindowCovering", "stop", {});
        c4WatchPosition(device, side);
        return;
    }
    await endpoint.command("closuresWindowCovering", "goToLiftPercentage", {percentageliftvalue: ui});
    c4WatchPosition(device, side);
}

const fzC4Position = {
    cluster: "closuresWindowCovering",
    type: ["attributeReport", "readResponse"],
    convert: (_model, msg, _publish, _options, meta) => {
        const raw = msg.data.currentPositionLiftPercentage;
        if (typeof raw !== "number" || raw > 100) return;
        const side = c4SideFromEndpoint(msg.endpoint.ID);
        if (!side) return;
        // The reversed motor reports 0 at fully open and 100 at fully closed.
        const position = c4Reversed(meta.device, side) ? 100 - raw : raw;
        // A cover group treats CLOSE as fully closed. Any position above 0 is open.
        c4Displayed.set(`${meta.device.ieeeAddr}:${msg.endpoint.ID}`, position);
        // Home Assistant disables Open at 100% and Close at 0%. During calibration
        // the ends are not known yet, so keep both buttons available.
        if (c4Calibrating.get(c4AimKey(meta.device, side))) {
            return {[`position_${side}`]: 50, [`state_${side}`]: "STOP"};
        }
        return {[`position_${side}`]: position, [`state_${side}`]: position === 0 ? "CLOSE" : "OPEN"};
    },
} satisfies Fz.Converter<"closuresWindowCovering", undefined, ["attributeReport", "readResponse"]>;

// Home Assistant only uses an expose named motor_state for the cover movement.
// lumiCurtainStatus publishes `status` and does not ignore the side endpoints.
const fzC4MotorState = {
    cluster: "manuSpecificLumi",
    type: ["attributeReport", "readResponse"],
    convert: (_model, msg) => {
        const value = msg.data[0x0421];
        if (typeof value !== "number" || msg.endpoint.ID !== 1) return;
        const motorState = {0: "Closing", 1: "Opening", 2: "Stopped", 3: "Blocked"}[value];
        if (motorState) return {motor_state: motorState};
        return undefined;
    },
} satisfies Fz.Converter<"manuSpecificLumi", ManuSpecificLumi, ["attributeReport", "readResponse"]>;

const tzC4Move: Tz.Converter = {
    key: ["state", "state_left", "state_right"],
    convertSet: async (_entity, key, value, meta) => {
        const device = meta.device;
        const side = c4SideFromCommand(key, meta);
        if (!device || !side || typeof value !== "string") return;
        await c4Command(device, side, value);
        const motion = value.toUpperCase();
        if (motion === "STOP") return;
        if (c4Calibrating.get(c4AimKey(device, side))) return c4Result(meta, side, {position: 50, state: "STOP"});
        return c4Result(meta, side, {position: motion === "OPEN" ? 100 : 0, state: motion});
    },
};

const tzC4Position: Tz.Converter = {
    key: ["position", "position_left", "position_right"],
    convertSet: async (_entity, key, value, meta) => {
        const device = meta.device;
        const side = c4SideFromCommand(key, meta);
        if (!device || !side) return;
        await c4Position(device, side, value);
        if (c4Calibrating.get(c4AimKey(device, side))) return c4Result(meta, side, {position: 50, state: "STOP"});
        return c4Result(meta, side, {position: Number(value)});
    },
    convertGet: async (_entity, key, meta) => {
        const device = meta.device;
        const side = c4SideFromCommand(key, meta);
        if (!device || !side) return;
        await c4ReadPosition(device, side);
    },
};

const tzC4Calibration: Tz.Converter = {
    key: ["calibration", "calibration_left", "calibration_right"],
    convertSet: async (_entity, key, value, meta) => {
        const device = meta.device;
        const side = c4SideFromCommand(key, meta);
        if (!device || !side || typeof value !== "string") return;
        const reversed = c4Reversed(device, side);
        // 0x01 is the motor's open end and 0x02 is its closed end. Reverse right
        // flips that direction, so start and end are swapped. Unswapped, the motor
        // stores the window as the open end, refuses Open, and runs Close past it.
        const lookup: Record<string, number> = {start: reversed ? 0x02 : 0x01, end: reversed ? 0x01 : 0x02, reset: 0x00};
        const code = lookup[value];
        if (code === undefined) return;
        await c4Endpoint(device, side).write<"manuSpecificLumi", ManuSpecificLumi>(
            "manuSpecificLumi",
            {[0x0407]: {value: code, type: 0x20}},
            {manufacturerCode: lumi.manufacturerCode, disableDefaultResponse: true},
        );
        const remembered = c4AimKey(device, side);
        if (value === "reset") {
            c4Aimed.delete(remembered);
            c4JustClosed.delete(remembered);
            c4CalibrationEnds.set(remembered, {open: false, closed: false});
            c4Calibrating.set(remembered, true);
            return c4Result(meta, side, {position: 50, state: "STOP"});
        }
        const ends = c4CalibrationEnds.get(remembered) ?? {open: false, closed: false};
        if (value === "start") {
            c4Aimed.set(remembered, 100);
            c4JustClosed.set(remembered, false);
            ends.open = true;
        }
        if (value === "end") {
            c4Aimed.set(remembered, 0);
            c4JustClosed.set(remembered, true);
            ends.closed = true;
        }
        c4CalibrationEnds.set(remembered, ends);
        c4Calibrating.set(remembered, !(ends.open && ends.closed));
        if (c4Calibrating.get(remembered)) return c4Result(meta, side, {position: 50, state: "STOP"});
        return c4Result(meta, side, {
            position: value === "start" ? 100 : 0,
            state: value === "start" ? "OPEN" : "CLOSE",
        });
    },
};

const tzC4ReverseRight: Tz.Converter = {
    key: ["reverse_right"],
    convertSet: (entity, key, value, meta) => {
        const device = meta.device;
        if (!device) return;
        device.meta.reverse_right = value;
        device.save();
        return {state: {reverse_right: value}};
    },
    convertGet: (entity, key, meta) => {
        return Promise.resolve({state: {reverse_right: !!meta.device?.meta?.reverse_right}});
    },
};

export const definitions: DefinitionWithExtend[] = [
    {
        zigbeeModel: ["lumi.bhf_light.acn001"],
        model: "ZNYB01LM",
        vendor: "Aqara",
        description: "Smart bathroom heater T1",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiZigbeeOTA(),
            m.identify(),
            m.light({effect: false, powerOnBehavior: false, colorTemp: {range: [153, 370]}}),
            m.ignoreClusterReport({cluster: "hvacFanCtrl"}),
            lumiBathroomHeaterT1(),
        ],
    },
    {
        zigbeeModel: ["lumi.curtain.acn011"],
        model: "ZNMHLDJ01LM",
        vendor: "Aqara",
        description: "Smart vertical blinds motor H1",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            m.identify(),
            m.windowCovering({controls: ["lift", "tilt"], coverInverted: true}),
            lumiCurtainManualOpenClose({valueOn: ["ON", 0], valueOff: ["OFF", 1]}),
            lumiCurtainStatus({access: "STATE_GET"}),
            lumiCurtainLastManualOperation({access: "STATE_GET"}),
            lumiCurtainTraverseTime({access: "STATE_GET"}),
            lumiCurtainCalibrationStatus({access: "STATE_GET"}),
            lumiCurtainCalibrated({access: "STATE_GET"}),
            lumiCurtainIdentifyBeep({lookup: {off: 0, short: 1, long: 2}}),
        ],
    },
    {
        zigbeeModel: ["lumi.flood.acn001"],
        model: "SJCGQ13LM",
        vendor: "Aqara",
        description: "Water leak sensor E1",
        fromZigbee: [fz.ias_water_leak_alarm_1, lumi.fromZigbee.lumi_specific, fz.battery],
        toZigbee: [],
        exposes: [e.water_leak(), e.battery(), e.battery_low(), e.battery_voltage(), e.device_temperature(), e.power_outage_count(false)],
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await endpoint.read("genPowerCfg", ["batteryVoltage"]);
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), m.quirkCheckinInterval("1_HOUR"), lumiZigbeeOTA()],
    },
    {
        zigbeeModel: ["lumi.airm.fhac01"],
        model: "KQJCMB11LM",
        vendor: "Aqara",
        description: "Air monitoring panel S1",
        fromZigbee: [fz.temperature, fz.humidity, lumi.fromZigbee.lumi_pm25, lumi.fromZigbee.lumi_co2],
        toZigbee: [],
        exposes: [e.temperature(), e.humidity(), e.pm25(), e.co2()],
        extend: [lumiZigbeeOTA()],
    },
    {
        zigbeeModel: ["lumi.magnet.acn001"],
        model: "MCCGQ14LM",
        vendor: "Aqara",
        description: "Door and window sensor E1",
        fromZigbee: [fz.ias_contact_alarm_1, lumi.fromZigbee.lumi_specific, fz.battery],
        toZigbee: [],
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        exposes: [e.contact(), e.battery(), e.battery_low(), e.battery_voltage()],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await endpoint.read("genPowerCfg", ["batteryVoltage"]);
        },
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            m.quirkCheckinInterval("1_HOUR"),
            // OTA request: "fieldControl":0, "manufacturerCode":4447, "imageType":10635, no available for now
            // https://github.com/Koenkk/zigbee-OTA/pull/138
            // lumiZigbeeOTA(),
        ],
    },
    {
        zigbeeModel: ["lumi.magnet.ac01"],
        model: "MCCGQ13LM",
        vendor: "Aqara",
        description: "Door and window sensor P1",
        fromZigbee: [lumi.fromZigbee.lumi_contact, fz.ias_contact_alarm_1, lumi.fromZigbee.lumi_specific],
        exposes: [e.contact(), e.tamper()],
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            m.quirkCheckinInterval("1_HOUR"),
            lumi.modernExtend.lumiP1Battery(),
            lumi.modernExtend.lumiP1DetectionDistance(),
            lumi.modernExtend.lumiP1Action(),
        ],
    },
    {
        zigbeeModel: ["lumi.dimmer.rcbac1"],
        model: "ZNDDMK11LM",
        vendor: "Aqara",
        description: "Smart lightstrip driver",
        fromZigbee: [lumi.fromZigbee.lumi_power, lumi.fromZigbee.lumi_specific, ...m.light({colorTemp: {range: undefined}, color: true}).fromZigbee],
        toZigbee: [
            lumi.toZigbee.lumi_dimmer_mode,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            ...m.light({colorTemp: {range: undefined}, color: true}).toZigbee,
        ],
        exposes: [
            e.power(),
            e.energy(),
            e.voltage(),
            e.device_temperature(),
            e.power_outage_memory(),
            // When in rgbw mode, only one of color and colortemp will be valid, and l2 will be invalid
            // Do not control l2 in rgbw mode
            e.light_brightness_colortemp_colorxy([153, 370]).removeFeature("color_temp_startup").withEndpoint("l1"),
            e.light_brightness_colortemp([153, 370]).removeFeature("color_temp_startup").withEndpoint("l2"),
            e.enum("dimmer_mode", ea.ALL, ["rgbw", "dual_ct"]).withDescription("Switch between rgbw mode or dual color temperature mode"),
        ],
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), m.deviceEndpoints({endpoints: {l1: 1, l2: 2}}), lumiZigbeeOTA()],
    },
    {
        zigbeeModel: ["lumi.light.aqcn02"],
        model: "ZNLDP12LM",
        vendor: "Aqara",
        description: "Light bulb",
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiLight({colorTemp: true, powerOutageMemory: "light"}), lumiZigbeeOTA()],
    },
    {
        zigbeeModel: ["lumi.light.acn003"],
        model: "ZNXDD01LM",
        vendor: "Aqara",
        description: "Ceiling light L1-350",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiLight({colorTemp: true, powerOutageMemory: "switch", levelConfig: {features: ["on_level"]}}),
            lumiZigbeeOTA(),
        ],
    },
    {
        zigbeeModel: ["lumi.light.acn033"],
        model: "HCXDD13LM",
        vendor: "Aqara",
        description: "Nebula ceiling lamp H1",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            m.light({colorTemp: {range: [153, 370], startup: false}, effect: false, powerOnBehavior: false}),
            lumiPowerOnBehavior(),
            lumiZigbeeOTA(),
        ],
    },
    {
        zigbeeModel: ["lumi.light.cwac02", "lumi.light.acn014"],
        model: "ZNLDP13LM",
        vendor: "Aqara",
        description: "Light bulb T1",
        whiteLabel: [{vendor: "Aqara", model: "LEDLBT1-L01"}],
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiZigbeeOTA(),
            lumiLight({colorTemp: true, powerOutageMemory: "switch"}),
            m.forceDeviceType({type: "Router"}),
            m.forcePowerSource({powerSource: "Mains (single phase)"}),
        ],
    },
    {
        zigbeeModel: ["lumi.light.cwopcn01"],
        model: "XDD11LM",
        vendor: "Aqara",
        description: "Opple MX960",
        meta: {turnsOffAtBrightness1: true},
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiLight({colorTemp: true, powerOutageMemory: "switch"}), lumiZigbeeOTA()],
    },
    {
        zigbeeModel: ["lumi.light.cwopcn02"],
        model: "XDD12LM",
        vendor: "Aqara",
        description: "Opple MX650",
        meta: {turnsOffAtBrightness1: true},
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA(), lumiLight({colorTemp: true, powerOutageMemory: "switch"})],
    },
    {
        zigbeeModel: ["lumi.light.cwopcn03"],
        model: "XDD13LM",
        vendor: "Aqara",
        description: "Opple MX480",
        meta: {turnsOffAtBrightness1: true},
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiLight({colorTemp: true, powerOutageMemory: "switch", colorTempRange: [175, 370]}),
            lumiZigbeeOTA(),
        ],
    },
    {
        zigbeeModel: ["lumi.light.cwjwcn01"],
        model: "JWSP001A",
        vendor: "Aqara",
        description: "Jiawen LED Driver & Dimmer",
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiLight({colorTemp: true, powerOutageMemory: "switch"})],
    },
    {
        zigbeeModel: ["lumi.light.cwjwcn02"],
        model: "JWDL001A",
        vendor: "Aqara",
        description: "Embedded spot led light",
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiLight({colorTemp: true, powerOutageMemory: "switch"})],
    },
    {
        zigbeeModel: ["lumi.sensor_switch"],
        model: "WXKG01LM",
        vendor: "Xiaomi",
        whiteLabel: [
            {vendor: "Xiaomi", model: "YTC4040GL"},
            {vendor: "Xiaomi", model: "YTC4006CN"},
            {vendor: "Xiaomi", model: "YTC4017CN"},
            {vendor: "Xiaomi", model: "ZHTZ02LM"},
        ],
        description: "Mi wireless switch",
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        fromZigbee: [lumi.fromZigbee.lumi_basic, lumi.fromZigbee.lumi_action_WXKG01LM],
        exposes: [
            e.battery(),
            e.action(["single", "double", "triple", "quadruple", "hold", "release", "many"]),
            e.battery_voltage(),
            e.power_outage_count(false),
        ],
        toZigbee: [],
        extend: [m.quirkCheckinInterval("1_HOUR")],
    },
    {
        zigbeeModel: ["lumi.sensor_switch.aq2", "lumi.remote.b1acn01"],
        model: "WXKG11LM",
        vendor: "Aqara",
        description: "Wireless mini switch",
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        exposes: [
            e.battery(),
            e.battery_voltage(),
            e.action(["single", "double", "triple", "quadruple", "hold", "release"]),
            e.device_temperature(),
            e.power_outage_count(),
        ],
        fromZigbee: [lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_action, lumi.fromZigbee.lumi_basic],
        toZigbee: [],
        extend: [m.quirkCheckinInterval("1_HOUR"), m.identify({isSleepy: true})],
    },
    {
        zigbeeModel: ["lumi.sensor_switch.aq3", "lumi.sensor_swit"],
        model: "WXKG12LM",
        vendor: "Aqara",
        description: "Wireless mini switch (with gyroscope)",
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        exposes: [e.battery(), e.action(["single", "double", "hold", "release", "shake"]), e.battery_voltage()],
        fromZigbee: [lumi.fromZigbee.lumi_basic, lumi.fromZigbee.lumi_action_multistate],
        toZigbee: [],
        extend: [m.quirkCheckinInterval("1_HOUR")],
    },
    {
        zigbeeModel: ["lumi.sensor_86sw1"],
        model: "WXKG03LM_rev1",
        vendor: "Aqara",
        description: "Wireless remote switch (single rocker), 2016 model",
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        exposes: [e.battery(), e.action(["single"]), e.battery_voltage()],
        fromZigbee: [lumi.fromZigbee.lumi_action, lumi.fromZigbee.lumi_basic],
        toZigbee: [],
        extend: [m.quirkCheckinInterval("1_HOUR"), lumiPreventReset()],
    },
    {
        zigbeeModel: ["lumi.remote.b186acn01"],
        model: "WXKG03LM_rev2",
        vendor: "Aqara",
        description: "Wireless remote switch (single rocker), 2018 model",
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        exposes: [e.battery(), e.action(["single", "double", "hold"]), e.battery_voltage()],
        fromZigbee: [lumi.fromZigbee.lumi_action, lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_basic],
        toZigbee: [],
        extend: [m.quirkCheckinInterval("1_HOUR"), lumiPreventReset()],
    },
    {
        zigbeeModel: ["lumi.remote.b186acn02"],
        model: "WXKG06LM",
        vendor: "Aqara",
        description: "Wireless remote switch D1 (single rocker)",
        fromZigbee: [lumi.fromZigbee.lumi_basic, lumi.fromZigbee.lumi_action, lumi.fromZigbee.lumi_action_multistate],
        toZigbee: [],
        exposes: [e.battery(), e.action(["single", "double", "hold"]), e.battery_voltage()],
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        extend: [m.quirkCheckinInterval("1_HOUR"), lumiPreventReset()],
        configure: async (device, coordinatorEndpoint) => {
            try {
                const endpoint = device.endpoints[1];
                await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff", "genPowerCfg"]);
            } catch {
                // fails for some but device works as expected: https://github.com/Koenkk/zigbee2mqtt/issues/9136
            }
        },
    },
    {
        zigbeeModel: ["lumi.light.acn132"],
        model: "LGYCDD01LM",
        vendor: "Aqara",
        whiteLabel: [{vendor: "Aqara", model: "RLS-K01D"}],
        description: "LED Strip T1",
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0515], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0516], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0517], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x051b], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x051c], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x051d], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x051e], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x051f], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0520], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0523], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0527], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0530], {manufacturerCode: manufacturerCode});
            await endpoint.read("genLevelCtrl", [0x0012], {});
            await endpoint.read("genLevelCtrl", [0x0013], {});
        },

        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiLight({
                colorTemp: true,
                color: {modes: ["xy"]},
                colorTempRange: [153, 370],
            }),
            m.forcePowerSource({powerSource: "Mains (single phase)"}),
            m.identify(),
            lumiPowerOnBehavior({lookup: {on: 0, previous: 1, off: 2}}),
            lumiZigbeeOTA(),
            lumi.lumiModernExtend.lumiDimmingRangeMin(),
            lumi.lumiModernExtend.lumiDimmingRangeMax(),
            lumi.lumiModernExtend.lumiOnOffDuration(),
            lumi.lumiModernExtend.lumiOffOnDuration(),
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "length",
                valueMin: 1,
                valueMax: 10,
                valueStep: 0.2,
                scale: 5,
                unit: "m",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x051b, type: 0x20},
                description: "LED strip length (5 x 20cm segments per meter)",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.binary<"manuSpecificLumi", ManuSpecificLumi>({
                name: "audio",
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x051c, type: 0x20},
                description: "Audio sync mode",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.enumLookup<"manuSpecificLumi", ManuSpecificLumi>({
                name: "audio_sensitivity",
                lookup: {low: 0, high: 2},
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x051e, type: 0x20},
                description: "Audio sync sensitivity",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.enumLookup<"manuSpecificLumi", ManuSpecificLumi>({
                name: "audio_effect",
                lookup: {random: 0, blink: 1, rainbow: 2, wave: 3},
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x051d, type: 0x23},
                description: "Audio effect",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            lumi.lumiModernExtend.lumiRGBEffect({breathing: 0, rainbow1: 1, chasing: 2, flash: 3, hopping: 4, rainbow2: 5, flicker: 6, dash: 7}),
            lumi.lumiModernExtend.lumiRGBEffectSpeed(),
            lumi.lumiModernExtend.lumiRGBEffectSegments(),
            lumi.lumiModernExtend.lumiRGBEffectColors(),
            lumi.lumiModernExtend.lumiSegmentColors(),
        ],
    },
    {
        zigbeeModel: ["lumi.sensor_86sw2", "lumi.sensor_86sw2.es1"],
        model: "WXKG02LM_rev1",
        vendor: "Aqara",
        description: "Wireless remote switch (double rocker), 2016 model",
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        exposes: [e.battery(), e.action(["single_left", "single_right", "single_both"]), e.battery_voltage(), e.power_outage_count(false)],
        fromZigbee: [lumi.fromZigbee.lumi_action, lumi.fromZigbee.lumi_basic],
        toZigbee: [],
        extend: [m.quirkCheckinInterval("1_HOUR"), lumiPreventReset()],
    },
    {
        zigbeeModel: ["lumi.remote.b286acn01"],
        model: "WXKG02LM_rev2",
        vendor: "Aqara",
        description: "Wireless remote switch (double rocker), 2018 model",
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        exposes: [
            e.battery(),
            e.action([
                "single_left",
                "single_right",
                "single_both",
                "double_left",
                "double_right",
                "double_both",
                "hold_left",
                "hold_right",
                "hold_both",
            ]),
            e.battery_voltage(),
        ],
        fromZigbee: [lumi.fromZigbee.lumi_action, lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_basic],
        toZigbee: [],
        extend: [m.quirkCheckinInterval("1_HOUR"), lumiPreventReset()],
    },
    {
        zigbeeModel: ["lumi.switch.b1laus01"],
        model: "WS-USC01",
        vendor: "Aqara",
        description: "Smart wall switch (no neutral, single rocker), US",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_specific],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_switch_operation_mode_opple,
            lumi.toZigbee.lumi_flip_indicator_light,
            lumi.toZigbee.lumi_switch_mode_switch,
            lumi.toZigbee.lumi_switch_power_outage_memory,
        ],
        exposes: [
            e.switch(),
            e.action(["single", "double"]),
            e.flip_indicator_light(),
            e.power_outage_memory(),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode"),
            e
                .enum("mode_switch", ea.ALL, ["anti_flicker_mode", "quick_mode"])
                .withDescription(
                    "Anti flicker mode can be used to solve blinking issues of some lights. Quick mode makes the device respond faster.",
                ),
            e.power_outage_count(),
            e.device_temperature().withAccess(ea.STATE),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint1 = device.getEndpoint(1);
            // set "event" mode
            await endpoint1.write<"manuSpecificLumi", ManuSpecificLumi>(
                "manuSpecificLumi",
                {mode: 1},
                {manufacturerCode: manufacturerCode, disableResponse: true},
            );
        },
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiZigbeeOTA(),
            lumiPreventReset(),
            m.forcePowerSource({powerSource: "Mains (single phase)"}),
        ],
    },
    {
        zigbeeModel: ["lumi.switch.b2laus01"],
        model: "WS-USC02",
        vendor: "Aqara",
        description: "Smart wall switch (no neutral, double rocker), US",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_specific],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_switch_operation_mode_opple,
            lumi.toZigbee.lumi_flip_indicator_light,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            lumi.toZigbee.lumi_switch_mode_switch,
        ],
        exposes: [
            e.switch().withEndpoint("top"),
            e.switch().withEndpoint("bottom"),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode for top button").withEndpoint("top"),
            e
                .enum("operation_mode", ea.ALL, ["control_relay", "decoupled"])
                .withDescription("Decoupled mode for bottom button")
                .withEndpoint("bottom"),
            e
                .enum("mode_switch", ea.ALL, ["anti_flicker_mode", "quick_mode"])
                .withDescription(
                    "Anti flicker mode can be used to solve blinking issues of some lights. Quick mode makes the device respond faster.",
                ),
            e.power_outage_count(),
            e.device_temperature().withAccess(ea.STATE),
            e.flip_indicator_light(),
            e.power_outage_memory(),
            e.action(["single_top", "single_bottom", "single_both", "double_top", "double_bottom", "double_both"]),
        ],
        meta: {multiEndpoint: true},
        endpoint: (device) => {
            return {top: 1, bottom: 2};
        },
        configure: async (device, coordinatorEndpoint) => {
            await device
                .getEndpoint(1)
                .write<"manuSpecificLumi", ManuSpecificLumi>(
                    "manuSpecificLumi",
                    {mode: 1},
                    {manufacturerCode: manufacturerCode, disableResponse: true},
                );
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA(), lumiPreventReset()],
    },
    {
        zigbeeModel: ["lumi.switch.b1naus01"],
        model: "WS-USC03",
        vendor: "Aqara",
        description: "Smart wall switch (with neutral, single rocker), US",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_power, lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_specific],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_power,
            lumi.toZigbee.lumi_switch_operation_mode_opple,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            lumi.toZigbee.lumi_flip_indicator_light,
        ],
        exposes: [
            e.switch(),
            e.action(["single", "double"]),
            e.flip_indicator_light(),
            e.power_outage_count(),
            e.device_temperature().withAccess(ea.STATE),
            e.power().withAccess(ea.STATE_GET),
            e.energy(),
            e.voltage(),
            e.power_outage_memory(),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode"),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint1 = device.getEndpoint(1);
            // set "event" mode
            await endpoint1.write<"manuSpecificLumi", ManuSpecificLumi>(
                "manuSpecificLumi",
                {mode: 1},
                {manufacturerCode: manufacturerCode, disableResponse: true},
            );
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA(), lumiPreventReset()],
    },
    {
        zigbeeModel: ["lumi.switch.b2naus01"],
        model: "WS-USC04",
        vendor: "Aqara",
        description: "Smart wall switch (with neutral, double rocker), US",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_power, lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_specific],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_power,
            lumi.toZigbee.lumi_switch_operation_mode_opple,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            lumi.toZigbee.lumi_flip_indicator_light,
        ],
        exposes: [
            e.switch().withEndpoint("top"),
            e.switch().withEndpoint("bottom"),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode for top button").withEndpoint("top"),
            e
                .enum("operation_mode", ea.ALL, ["control_relay", "decoupled"])
                .withDescription("Decoupled mode for bottom button")
                .withEndpoint("bottom"),
            e.power_outage_count(),
            e.device_temperature().withAccess(ea.STATE),
            e.flip_indicator_light(),
            e.power().withAccess(ea.STATE_GET),
            e.energy(),
            e.voltage(),
            e.power_outage_memory(),
            e.action(["single_top", "single_bottom", "single_both", "double_top", "double_bottom", "double_both"]),
        ],
        meta: {multiEndpoint: true, multiEndpointSkip: ["power", "energy"]},
        endpoint: (device) => {
            return {top: 1, bottom: 2};
        },
        configure: async (device, coordinatorEndpoint) => {
            await device
                .getEndpoint(1)
                .write<"manuSpecificLumi", ManuSpecificLumi>(
                    "manuSpecificLumi",
                    {mode: 1},
                    {manufacturerCode: manufacturerCode, disableResponse: true},
                );
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA(), lumiPreventReset()],
    },
    {
        zigbeeModel: ["lumi.switch.l1acn1"],
        model: "QBKG27LM",
        vendor: "Aqara",
        description: "Smart wall switch H1 (no neutral, single rocker)",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_specific, lumi.fromZigbee.lumi_action_multistate],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_switch_operation_mode_opple,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            lumi.toZigbee.lumi_led_disabled_night,
            lumi.toZigbee.lumi_flip_indicator_light,
            lumi.toZigbee.lumi_switch_mode_switch,
        ],
        exposes: [
            e.switch(),
            e.device_temperature(),
            e.power_outage_memory(),
            e.led_disabled_night(),
            e.flip_indicator_light(),
            e.action(["single", "double"]),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode"),
            e.power_outage_count(),
            e
                .enum("mode_switch", ea.ALL, ["anti_flicker_mode", "quick_mode"])
                .withDescription(
                    "Anti flicker mode can be used to solve blinking issues of some lights. Quick mode makes the device respond faster.",
                ),
        ],
        configure: async (device, coordinatorEndpoint) => {
            await device
                .getEndpoint(1)
                .write<"manuSpecificLumi", ManuSpecificLumi>(
                    "manuSpecificLumi",
                    {mode: 1},
                    {manufacturerCode: manufacturerCode, disableResponse: true},
                );
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA(), lumiPreventReset()],
    },
    {
        zigbeeModel: ["lumi.switch.l2acn1"],
        model: "QBKG28LM",
        vendor: "Aqara",
        description: "Smart wall switch H1 (no neutral, double rocker)",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_specific],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_switch_operation_mode_opple,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            lumi.toZigbee.lumi_flip_indicator_light,
            lumi.toZigbee.lumi_led_disabled_night,
            lumi.toZigbee.lumi_switch_mode_switch,
        ],
        meta: {multiEndpoint: true},
        endpoint: (device) => {
            return {left: 1, right: 2};
        },
        exposes: [
            e.switch().withEndpoint("left"),
            e.switch().withEndpoint("right"),
            e.device_temperature(),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode for left button").withEndpoint("left"),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode for right button").withEndpoint("right"),
            e.action(["single_left", "double_left", "single_right", "double_right", "single_both", "double_both"]),
            e.power_outage_memory(),
            e.flip_indicator_light(),
            e.led_disabled_night(),
            e
                .enum("mode_switch", ea.ALL, ["anti_flicker_mode", "quick_mode"])
                .withDescription(
                    "Anti flicker mode can be used to solve blinking issues of some lights. Quick mode makes the device respond faster.",
                ),
        ],
        configure: async (device, coordinatorEndpoint) => {
            await device
                .getEndpoint(1)
                .write<"manuSpecificLumi", ManuSpecificLumi>(
                    "manuSpecificLumi",
                    {mode: 1},
                    {manufacturerCode: manufacturerCode, disableResponse: true},
                );
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA(), lumiPreventReset()],
    },
    {
        zigbeeModel: ["lumi.switch.l3acn1"],
        model: "QBKG29LM",
        vendor: "Aqara",
        description: "Smart wall switch H1 (no neutral, triple rocker)",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_specific],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_switch_operation_mode_opple,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            lumi.toZigbee.lumi_flip_indicator_light,
            lumi.toZigbee.lumi_led_disabled_night,
            lumi.toZigbee.lumi_switch_mode_switch,
        ],
        meta: {multiEndpoint: true},
        endpoint: (device) => ({left: 1, center: 2, right: 3}),
        exposes: [
            e.switch().withEndpoint("left"),
            e.switch().withEndpoint("center"),
            e.switch().withEndpoint("right"),
            e.power_outage_memory(),
            e.flip_indicator_light(),
            e.led_disabled_night(),
            e.power_outage_count(),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode for left button").withEndpoint("left"),
            e
                .enum("operation_mode", ea.ALL, ["control_relay", "decoupled"])
                .withDescription("Decoupled mode for center button")
                .withEndpoint("center"),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode for right button").withEndpoint("right"),
            e
                .enum("mode_switch", ea.ALL, ["anti_flicker_mode", "quick_mode"])
                .withDescription(
                    "Anti flicker mode can be used to solve blinking issues of some lights. Quick mode makes the device respond faster.",
                ),
            e.device_temperature().withAccess(ea.STATE),
            e.action([
                "single_left",
                "double_left",
                "single_center",
                "double_center",
                "single_right",
                "double_right",
                "single_left_center",
                "double_left_center",
                "single_left_right",
                "double_left_right",
                "single_center_right",
                "double_center_right",
                "single_all",
                "double_all",
            ]),
        ],
        configure: async (device, coordinatorEndpoint) => {
            await device
                .getEndpoint(1)
                .write<"manuSpecificLumi", ManuSpecificLumi>(
                    "manuSpecificLumi",
                    {mode: 1},
                    {manufacturerCode: manufacturerCode, disableResponse: true},
                );
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiPreventReset()],
    },
    {
        zigbeeModel: ["lumi.switch.n1acn1"],
        model: "QBKG30LM",
        vendor: "Aqara",
        description: "Smart wall switch H1 Pro (with neutral, single rocker)",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_power, lumi.fromZigbee.lumi_specific, lumi.fromZigbee.lumi_action_multistate],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_switch_operation_mode_opple,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            lumi.toZigbee.lumi_led_disabled_night,
            lumi.toZigbee.lumi_flip_indicator_light,
        ],
        exposes: [
            e.switch(),
            e.power(),
            e.energy(),
            e.voltage(),
            e.device_temperature(),
            e.power_outage_memory(),
            e.led_disabled_night(),
            e.flip_indicator_light(),
            e.action(["single", "double"]),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode"),
            e.power_outage_count(),
        ],
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA(), lumiPreventReset()],
    },
    {
        zigbeeModel: ["lumi.switch.n2acn1"],
        model: "QBKG31LM",
        vendor: "Aqara",
        description: "Smart wall switch H1 Pro (with neutral, double rocker)",
        meta: {multiEndpoint: true, multiEndpointSkip: ["power", "energy"]},
        endpoint: (device) => {
            return {left: 1, right: 2};
        },
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_power, lumi.fromZigbee.lumi_specific, lumi.fromZigbee.lumi_action_multistate],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_switch_operation_mode_opple,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            lumi.toZigbee.lumi_led_disabled_night,
            lumi.toZigbee.lumi_flip_indicator_light,
        ],
        exposes: [
            e.switch().withEndpoint("left"),
            e.switch().withEndpoint("right"),
            e.power(),
            e.energy(),
            e.voltage(),
            e.device_temperature(),
            e.power_outage_memory(),
            e.led_disabled_night(),
            e.flip_indicator_light(),
            e.action(["single_left", "single_right", "single_both", "double_left", "double_right", "double_both"]),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode for left button").withEndpoint("left"),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode for right button").withEndpoint("right"),
            e.power_outage_count(),
        ],
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA(), lumiPreventReset()],
    },
    {
        zigbeeModel: ["lumi.switch.n3acn1"],
        model: "QBKG32LM",
        vendor: "Aqara",
        description: "Smart wall switch H1 Pro (with neutral, triple rocker)",
        meta: {multiEndpoint: true},
        endpoint: (device) => {
            return {left: 1, center: 2, right: 3};
        },
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_power, lumi.fromZigbee.lumi_specific, lumi.fromZigbee.lumi_action_multistate],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_switch_operation_mode_opple,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            lumi.toZigbee.lumi_led_disabled_night,
            lumi.toZigbee.lumi_flip_indicator_light,
        ],
        exposes: [
            e.switch().withEndpoint("left"),
            e.switch().withEndpoint("right"),
            e.switch().withEndpoint("center"),
            e.power(),
            e.energy(),
            e.voltage(),
            e.device_temperature(),
            e.power_outage_memory(),
            e.led_disabled_night(),
            e.flip_indicator_light(),
            e.action([
                "single_left",
                "double_left",
                "single_center",
                "double_center",
                "single_right",
                "double_right",
                "single_left_center",
                "double_left_center",
                "single_left_right",
                "double_left_right",
                "single_center_right",
                "double_center_right",
                "single_all",
                "double_all",
            ]),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode for left button").withEndpoint("left"),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode for right button").withEndpoint("right"),
            e
                .enum("operation_mode", ea.ALL, ["control_relay", "decoupled"])
                .withDescription("Decoupled mode for center button")
                .withEndpoint("center"),
            e.power_outage_count(),
        ],
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA(), lumiPreventReset()],
    },
    {
        zigbeeModel: ["lumi.switch.l1aeu1"],
        model: "WS-EUK01",
        vendor: "Aqara",
        description: "Smart wall switch H1 EU (no neutral, single rocker)",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_specific],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_switch_operation_mode_opple,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            lumi.toZigbee.lumi_flip_indicator_light,
            lumi.toZigbee.lumi_led_disabled_night,
            lumi.toZigbee.lumi_switch_mode_switch,
        ],
        exposes: [
            e.switch(),
            e.action(["single", "double"]),
            e.power_outage_memory(),
            e.flip_indicator_light(),
            e.led_disabled_night(),
            e.power_outage_count(),
            e.device_temperature().withAccess(ea.STATE),
            e.operation_mode_select(["control_relay", "decoupled"]).withDescription("Switches between direct relay control and action sending only"),
            e
                .mode_switch_select(["anti_flicker_mode", "quick_mode"])
                .withDescription(
                    "Features. Anti flicker mode can be used to solve blinking issues of some lights." +
                        "Quick mode makes the device respond faster.",
                ),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint1 = device.getEndpoint(1);
            // set "event" mode
            await endpoint1.write<"manuSpecificLumi", ManuSpecificLumi>(
                "manuSpecificLumi",
                {mode: 1},
                {manufacturerCode: manufacturerCode, disableResponse: true},
            );
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiPreventReset()],
    },
    {
        zigbeeModel: ["lumi.switch.l2aeu1"],
        model: "WS-EUK02",
        vendor: "Aqara",
        description: "Smart wall switch H1 EU (no neutral, double rocker)",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_specific],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_switch_operation_mode_opple,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            lumi.toZigbee.lumi_flip_indicator_light,
            lumi.toZigbee.lumi_led_disabled_night,
            lumi.toZigbee.lumi_switch_mode_switch,
        ],
        meta: {multiEndpoint: true},
        endpoint: (_device) => {
            return {left: 1, right: 2};
        },
        exposes: [
            e.switch().withEndpoint("left"),
            e.switch().withEndpoint("right"),
            e.power_outage_memory(),
            e.flip_indicator_light(),
            e.led_disabled_night(),
            e.power_outage_count(),
            e.device_temperature().withAccess(ea.STATE),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode for left button").withEndpoint("left"),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode for right button").withEndpoint("right"),
            e
                .enum("mode_switch", ea.ALL, ["anti_flicker_mode", "quick_mode"])
                .withDescription(
                    "Anti flicker mode can be used to solve blinking issues of some lights. Quick mode makes the device respond faster.",
                ),
            e.action(["single_left", "double_left", "single_right", "double_right", "single_both", "double_both"]),
        ],
        configure: async (device, coordinatorEndpoint) => {
            await device
                .getEndpoint(1)
                .write<"manuSpecificLumi", ManuSpecificLumi>(
                    "manuSpecificLumi",
                    {mode: 1},
                    {manufacturerCode: manufacturerCode, disableResponse: true},
                );
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiPreventReset()],
    },
    {
        zigbeeModel: ["lumi.switch.n1aeu1"],
        model: "WS-EUK03",
        vendor: "Aqara",
        description: "Smart wall switch H1 EU (with neutral, single rocker)",
        fromZigbee: [fz.on_off, fz.electrical_measurement, lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_specific],
        toZigbee: [
            tz.on_off,
            tz.electrical_measurement_power,
            lumi.toZigbee.lumi_switch_operation_mode_opple,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            lumi.toZigbee.lumi_flip_indicator_light,
            lumi.toZigbee.lumi_led_disabled_night,
        ],
        exposes: [
            e.switch(),
            e.action(["single", "double"]),
            e.power().withAccess(ea.STATE_GET),
            e.energy(),
            e.flip_indicator_light(),
            e.power_outage_memory(),
            e.device_temperature().withAccess(ea.STATE),
            e.led_disabled_night(),
            e.power_outage_count(),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode"),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint1 = device.getEndpoint(1);
            // set "event" mode
            await endpoint1.write<"manuSpecificLumi", ManuSpecificLumi>(
                "manuSpecificLumi",
                {mode: 1},
                {manufacturerCode: manufacturerCode, disableResponse: true},
            );
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA(), lumiPreventReset()],
    },
    {
        zigbeeModel: ["lumi.switch.n2aeu1"],
        model: "WS-EUK04",
        vendor: "Aqara",
        description: "Smart wall switch H1 EU (with neutral, double rocker)",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_power, lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_specific],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_power,
            lumi.toZigbee.lumi_switch_operation_mode_opple,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            lumi.toZigbee.lumi_flip_indicator_light,
            lumi.toZigbee.lumi_led_disabled_night,
        ],
        meta: {multiEndpoint: true, multiEndpointSkip: ["power", "energy"]},
        endpoint: (device) => {
            return {left: 1, right: 2};
        },
        exposes: [
            e.switch().withEndpoint("left"),
            e.switch().withEndpoint("right"),
            e.power().withAccess(ea.STATE_GET),
            e.energy(),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode for left button").withEndpoint("left"),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode for right button").withEndpoint("right"),
            e.action(["single_left", "double_left", "single_right", "double_right", "single_both", "double_both"]),
            e.device_temperature().withAccess(ea.STATE),
            e.power_outage_memory(),
            e.flip_indicator_light(),
            e.led_disabled_night(),
            e.power_outage_count(),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint1 = device.getEndpoint(1);
            // set "event" mode
            await endpoint1.write<"manuSpecificLumi", ManuSpecificLumi>(
                "manuSpecificLumi",
                {mode: 1},
                {manufacturerCode: manufacturerCode, disableResponse: true},
            );
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA(), lumiPreventReset()],
    },
    {
        zigbeeModel: ["lumi.ctrl_neutral1"],
        model: "QBKG04LM",
        vendor: "Aqara",
        description: "Smart wall switch (no neutral, single rocker)",
        fromZigbee: [lumi.fromZigbee.lumi_on_off, lumi.fromZigbee.lumi_action, lumi.fromZigbee.lumi_operation_mode_basic],
        exposes: [
            e.switch(),
            e.action(["release", "hold", "double", "single", "hold_release"]),
            e.enum("operation_mode", ea.STATE_SET, ["control_relay", "decoupled"]).withDescription("Decoupled mode"),
        ],
        toZigbee: [tz.on_off, {...lumi.toZigbee.lumi_switch_operation_mode_basic, convertGet: null}],
        endpoint: (device) => {
            return {system: 1, default: 2};
        },
        extend: [lumiZigbeeOTA(), lumiPreventReset(), m.forceDeviceType({type: "EndDevice"})],
    },
    {
        zigbeeModel: ["lumi.ctrl_ln1.aq1", "lumi.ctrl_ln1"],
        model: "QBKG11LM",
        vendor: "Aqara",
        description: "Smart wall switch (with neutral, single rocker)",
        fromZigbee: [
            lumi.fromZigbee.lumi_action,
            lumi.fromZigbee.lumi_action_multistate,
            lumi.fromZigbee.lumi_on_off,
            lumi.fromZigbee.lumi_basic,
            lumi.fromZigbee.lumi_operation_mode_basic,
            fz.ignore_multistate_report,
            lumi.fromZigbee.lumi_power,
        ],
        exposes: [
            e.switch(),
            e.power().withAccess(ea.STATE_GET),
            e.device_temperature(),
            e.energy(),
            e.action(["single", "double", "release", "hold"]),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode"),
            e.power_outage_memory().withAccess(ea.STATE_SET),
        ],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_switch_operation_mode_basic,
            lumi.toZigbee.lumi_power,
            lumi.toZigbee.lumi_switch_power_outage_memory,
        ],
        endpoint: (device) => {
            return {system: 1};
        },
        extend: [lumiZigbeeOTA(), lumiPreventReset(), m.forcePowerSource({powerSource: "Mains (single phase)"})],
    },
    {
        zigbeeModel: ["lumi.ctrl_neutral2"],
        model: "QBKG03LM",
        vendor: "Aqara",
        description: "Smart wall switch (no neutral, double rocker)",
        fromZigbee: [lumi.fromZigbee.lumi_action, lumi.fromZigbee.lumi_on_off, lumi.fromZigbee.lumi_operation_mode_basic, lumi.fromZigbee.lumi_basic],
        exposes: [
            e.switch().withEndpoint("left"),
            e.switch().withEndpoint("right"),
            e.device_temperature(),
            e.action([
                "release_left",
                "release_right",
                "release_both",
                "double_left",
                "double_right",
                "single_left",
                "single_right",
                "hold_release_left",
                "hold_release_left",
            ]),
            e
                .enum("operation_mode", ea.STATE_SET, ["control_left_relay", "control_right_relay", "decoupled"])
                .withDescription("Operation mode for left button")
                .withEndpoint("left")
                .withCategory("config"),
            e
                .enum("operation_mode", ea.STATE_SET, ["control_left_relay", "control_right_relay", "decoupled"])
                .withDescription("Operation mode for right button")
                .withEndpoint("right")
                .withCategory("config"),
        ],
        toZigbee: [tz.on_off, {...lumi.toZigbee.lumi_switch_operation_mode_basic, convertGet: null}, lumi.toZigbee.lumi_power],
        meta: {multiEndpoint: true},
        endpoint: (device) => {
            return {system: 1, left: 2, right: 3};
        },
        extend: [lumiZigbeeOTA(), lumiPreventReset(), m.forceDeviceType({type: "EndDevice"})],
    },
    {
        zigbeeModel: ["lumi.ctrl_ln2.aq1", "lumi.ctrl_ln2"],
        model: "QBKG12LM",
        vendor: "Aqara",
        description: "Smart wall switch (with neutral, double rocker)",
        fromZigbee: [
            lumi.fromZigbee.lumi_action,
            lumi.fromZigbee.lumi_action_multistate,
            lumi.fromZigbee.lumi_on_off,
            lumi.fromZigbee.lumi_basic,
            lumi.fromZigbee.lumi_operation_mode_basic,
            lumi.fromZigbee.lumi_power,
        ],
        exposes: [
            e.switch().withEndpoint("left"),
            e.switch().withEndpoint("right"),
            e.device_temperature(),
            e.energy(),
            e.power().withAccess(ea.STATE_GET),
            e.action([
                "single_left",
                "single_right",
                "single_both",
                "double_left",
                "double_right",
                "double_both",
                "hold_left",
                "hold_right",
                "hold_both",
                "release_left",
                "release_right",
                "release_both",
            ]),
            e
                .enum("operation_mode", ea.ALL, ["control_left_relay", "control_right_relay", "decoupled"])
                .withDescription("Operation mode for left button")
                .withEndpoint("left"),
            e
                .enum("operation_mode", ea.ALL, ["control_left_relay", "control_right_relay", "decoupled"])
                .withDescription("Operation mode for right button")
                .withEndpoint("right"),
        ],
        meta: {multiEndpoint: true, multiEndpointSkip: ["power", "energy"]},
        toZigbee: [tz.on_off, lumi.toZigbee.lumi_switch_operation_mode_basic, lumi.toZigbee.lumi_power],
        endpoint: (device) => {
            return {left: 1, right: 2, system: 1};
        },
        extend: [lumiZigbeeOTA(), lumiPreventReset(), m.forcePowerSource({powerSource: "Mains (single phase)"})],
    },
    {
        zigbeeModel: ["lumi.remote.b286acn02"],
        model: "WXKG07LM",
        vendor: "Aqara",
        description: "Wireless remote switch D1 (double rocker)",
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        fromZigbee: [lumi.fromZigbee.lumi_basic, lumi.fromZigbee.lumi_action, lumi.fromZigbee.lumi_action_multistate],
        toZigbee: [],
        endpoint: (device) => {
            return {left: 1, right: 2, both: 3};
        },
        exposes: [
            e.battery(),
            e.battery_voltage(),
            e.action([
                "single_left",
                "single_right",
                "single_both",
                "double_left",
                "double_right",
                "double_both",
                "hold_left",
                "hold_right",
                "hold_both",
            ]),
        ],
        extend: [m.quirkCheckinInterval("1_HOUR"), lumiPreventReset()],
    },
    {
        zigbeeModel: ["lumi.switch.b1lacn02"],
        model: "QBKG21LM",
        vendor: "Aqara",
        description: "Smart wall switch D1 (no neutral, single rocker)",
        fromZigbee: [lumi.fromZigbee.lumi_on_off, lumi.fromZigbee.lumi_action, lumi.fromZigbee.lumi_operation_mode_basic],
        exposes: [
            e.switch(),
            e.action(["release", "hold", "double", "single", "hold_release"]),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode"),
        ],
        toZigbee: [tz.on_off, lumi.toZigbee.lumi_switch_operation_mode_basic],
        endpoint: (device) => {
            return {system: 1, default: 2};
        },
        extend: [lumiPreventReset(), m.forceDeviceType({type: "EndDevice"}), m.forcePowerSource({powerSource: "Mains (single phase)"})],
    },
    {
        zigbeeModel: ["lumi.switch.b2lacn02"],
        model: "QBKG22LM",
        vendor: "Aqara",
        description: "Smart wall switch D1 (no neutral, double rocker)",
        fromZigbee: [lumi.fromZigbee.lumi_on_off, lumi.fromZigbee.lumi_action, lumi.fromZigbee.lumi_operation_mode_basic],
        exposes: [
            e.switch().withEndpoint("left"),
            e.switch().withEndpoint("right"),
            e.action([
                "release_left",
                "release_right",
                "release_both",
                "double_left",
                "double_right",
                "single_left",
                "single_right",
                "hold_release_left",
                "hold_release_left",
            ]),
            e
                .enum("operation_mode", ea.ALL, ["control_left_relay", "control_right_relay", "decoupled"])
                .withDescription("Operation mode for left button")
                .withEndpoint("left"),
            e
                .enum("operation_mode", ea.ALL, ["control_left_relay", "control_right_relay", "decoupled"])
                .withDescription("Operation mode for right button")
                .withEndpoint("right"),
        ],
        toZigbee: [tz.on_off, lumi.toZigbee.lumi_switch_operation_mode_basic],
        meta: {multiEndpoint: true},
        endpoint: (device) => {
            return {system: 1, left: 2, right: 3};
        },
        extend: [lumiPreventReset(), m.forceDeviceType({type: "EndDevice"})],
    },
    {
        zigbeeModel: ["lumi.switch.l3acn3"],
        model: "QBKG25LM",
        vendor: "Aqara",
        description: "Smart wall switch D1 (no neutral, triple rocker)",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_specific],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_switch_operation_mode_opple,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            lumi.toZigbee.lumi_led_disabled_night,
            lumi.toZigbee.lumi_switch_mode_switch,
            lumi.toZigbee.lumi_flip_indicator_light,
        ],
        meta: {multiEndpoint: true},
        endpoint: (device) => {
            return {left: 1, center: 2, right: 3};
        },
        exposes: [
            e.switch().withEndpoint("left"),
            e.switch().withEndpoint("center"),
            e.switch().withEndpoint("right"),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode for left button").withEndpoint("left"),
            e
                .enum("operation_mode", ea.ALL, ["control_relay", "decoupled"])
                .withDescription("Decoupled mode for center button")
                .withEndpoint("center"),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode for right button").withEndpoint("right"),
            e
                .enum("mode_switch", ea.ALL, ["anti_flicker_mode", "quick_mode"])
                .withDescription(
                    "Anti flicker mode can be used to solve blinking issues of some lights. Quick mode makes the device respond faster.",
                ),
            e.power_outage_memory(),
            e.led_disabled_night(),
            e.device_temperature().withAccess(ea.STATE),
            e.flip_indicator_light(),
            e.action([
                "left_single",
                "left_double",
                "center_single",
                "center_double",
                "right_single",
                "right_double",
                "single_left_center",
                "double_left_center",
                "single_left_right",
                "double_left_right",
                "single_center_right",
                "double_center_right",
                "single_all",
                "double_all",
            ]),
            e.power_outage_count(),
        ],
        configure: async (device, coordinatorEndpoint) => {
            await device
                .getEndpoint(1)
                .write<"manuSpecificLumi", ManuSpecificLumi>(
                    "manuSpecificLumi",
                    {mode: 1},
                    {manufacturerCode: manufacturerCode, disableResponse: true},
                );
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA(), lumiPreventReset()],
    },
    {
        zigbeeModel: ["lumi.switch.n3acn3"],
        model: "QBKG26LM",
        vendor: "Aqara",
        description: "Smart wall switch D1 (with neutral, triple rocker)",
        exposes: [
            e.switch().withEndpoint("left"),
            e.switch().withEndpoint("center"),
            e.switch().withEndpoint("right"),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode for left button").withEndpoint("left"),
            e
                .enum("operation_mode", ea.ALL, ["control_relay", "decoupled"])
                .withDescription("Decoupled mode for center button")
                .withEndpoint("center"),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode for right button").withEndpoint("right"),
            e.power().withAccess(ea.STATE),
            e.power_outage_memory(),
            e.led_disabled_night(),
            e.voltage(),
            e.energy(),
            e.device_temperature().withAccess(ea.STATE),
            e.flip_indicator_light(),
            e.action([
                "single_left",
                "double_left",
                "single_center",
                "double_center",
                "single_right",
                "double_right",
                "single_left_center",
                "double_left_center",
                "single_left_right",
                "double_left_right",
                "single_center_right",
                "double_center_right",
                "single_all",
                "double_all",
            ]),
        ],
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_power, lumi.fromZigbee.lumi_specific, lumi.fromZigbee.lumi_action_multistate],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_switch_operation_mode_opple,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            lumi.toZigbee.lumi_led_disabled_night,
            lumi.toZigbee.lumi_flip_indicator_light,
        ],
        meta: {multiEndpoint: true},
        endpoint: (device) => {
            return {left: 1, center: 2, right: 3};
        },
        configure: async (device, coordinatorEndpoint) => {
            await device
                .getEndpoint(1)
                .write<"manuSpecificLumi", ManuSpecificLumi>(
                    "manuSpecificLumi",
                    {mode: 1},
                    {manufacturerCode: manufacturerCode, disableResponse: true},
                );
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA(), lumiPreventReset()],
    },
    {
        zigbeeModel: ["lumi.switch.b1nacn02"],
        model: "QBKG23LM",
        vendor: "Aqara",
        description: "Smart wall switch D1 (with neutral, single rocker)",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_power, lumi.fromZigbee.lumi_basic, lumi.fromZigbee.lumi_action_multistate],
        toZigbee: [tz.on_off, lumi.toZigbee.lumi_power, lumi.toZigbee.lumi_switch_operation_mode_basic],
        endpoint: (device) => {
            return {system: 1};
        },
        exposes: [
            e.switch(),
            e.power().withAccess(ea.STATE_GET),
            e.energy(),
            e.device_temperature().withAccess(ea.STATE),
            e.voltage(),
            e.action(["single", "release"]),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode"),
        ],
        extend: [lumiZigbeeOTA(), lumiPreventReset(), m.forceDeviceType({type: "Router"}), m.forcePowerSource({powerSource: "Mains (single phase)"})],
    },
    {
        zigbeeModel: ["lumi.switch.b2nacn02"],
        model: "QBKG24LM",
        vendor: "Aqara",
        description: "Smart wall switch D1 (with neutral, double rocker)",
        fromZigbee: [
            fz.on_off,
            lumi.fromZigbee.lumi_power,
            lumi.fromZigbee.lumi_action_multistate,
            lumi.fromZigbee.lumi_operation_mode_basic,
            lumi.fromZigbee.lumi_specific,
            lumi.fromZigbee.lumi_basic,
        ],
        toZigbee: [tz.on_off, lumi.toZigbee.lumi_power, lumi.toZigbee.lumi_switch_operation_mode_basic],
        meta: {multiEndpoint: true, multiEndpointSkip: ["power", "energy"]},
        endpoint: (device) => {
            return {left: 1, right: 2, system: 1};
        },
        exposes: [
            e.switch().withEndpoint("left"),
            e.switch().withEndpoint("right"),
            e.energy(),
            e.power().withAccess(ea.STATE_GET),
            e.action(["hold_left", "single_left", "double_left", "single_right", "double_right", "single_both", "double_both"]),
            e
                .enum("operation_mode", ea.ALL, ["control_left_relay", "decoupled"])
                .withDescription("Decoupled mode for left button")
                .withEndpoint("left"),
            e
                .enum("operation_mode", ea.ALL, ["control_right_relay", "decoupled"])
                .withDescription("Decoupled mode for right button")
                .withEndpoint("right"),
        ],
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA(), lumiPreventReset()],
    },
    {
        zigbeeModel: ["lumi.switch.b1lacn01"],
        model: "QBKG17LM",
        vendor: "Aqara",
        description: "Smart wall switch T1 (no neutral, single rocker)",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiZigbeeOTA(),
            lumiOnOff({powerOutageMemory: "binary", operationMode: true}),
            lumiLedDisabledNight(),
            lumiFlipIndicatorLight(),
            lumiAction({actionLookup: {single: 1, double: 2}}),
            lumiPreventReset(),
        ],
    },
    {
        zigbeeModel: ["lumi.switch.b2lacn01"],
        model: "QBKG18LM",
        vendor: "Aqara",
        description: "Smart wall switch T1 (no neutral, double rocker)",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiZigbeeOTA(),
            m.deviceEndpoints({endpoints: {left: 1, right: 2}}),
            lumiOnOff({powerOutageMemory: "binary", operationMode: true, endpointNames: ["left", "right"]}),
            lumiLedDisabledNight(),
            lumiFlipIndicatorLight(),
            lumiAction({actionLookup: {single: 1, double: 2}, buttonLookup: {left: 41, right: 42, both: 51}}),
            lumiPreventReset(),
        ],
    },
    {
        zigbeeModel: ["lumi.switch.b1nacn01"],
        model: "QBKG19LM",
        vendor: "Aqara",
        description: "Smart wall switch T1 (with neutral, single rocker)",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiZigbeeOTA(),
            lumiOnOff({powerOutageMemory: "binary", operationMode: true}),
            lumiLedDisabledNight(),
            lumiFlipIndicatorLight(),
            lumiAction({actionLookup: {single: 1, double: 2}}),
            lumiElectricityMeter(),
            lumiPower(),
            lumiPreventReset(),
        ],
    },
    {
        zigbeeModel: ["lumi.switch.b2nacn01"],
        model: "QBKG20LM",
        vendor: "Aqara",
        description: "Smart wall switch T1 (with neutral, double rocker)",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            m.forceDeviceType({type: "Router"}),
            m.forcePowerSource({powerSource: "Mains (single phase)"}),
            lumiZigbeeOTA(),
            m.deviceEndpoints({endpoints: {left: 1, right: 2}}),
            lumiOnOff({powerOutageMemory: "binary", operationMode: true, endpointNames: ["left", "right"]}),
            lumiLedDisabledNight(),
            lumiFlipIndicatorLight(),
            lumiAction({actionLookup: {single: 1, double: 2}, buttonLookup: {left: 41, right: 42, both: 51}}),
            lumiElectricityMeter(),
            lumiPower(),
            lumiPreventReset(),
        ],
    },
    {
        zigbeeModel: ["lumi.switch.b3l01"],
        model: "QBKG33LM",
        vendor: "Aqara",
        description: "Smart wall switch T1 (no neutral, triple rocker)",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiZigbeeOTA(),
            m.deviceEndpoints({endpoints: {left: 1, center: 2, right: 3}}),
            lumiOnOff({powerOutageMemory: "binary", operationMode: true, endpointNames: ["left", "center", "right"]}),
            lumiLedDisabledNight(),
            lumiFlipIndicatorLight(),
            lumiAction({
                actionLookup: {single: 1, double: 2},
                buttonLookup: {
                    left: 41,
                    center: 42,
                    right: 43,
                    left_center: 51,
                    left_right: 52,
                    center_right: 53,
                    all: 61,
                },
            }),
            lumiPreventReset(),
        ],
    },
    {
        zigbeeModel: ["lumi.switch.b3n01"],
        model: "QBKG34LM",
        vendor: "Aqara",
        description: "Smart wall switch T1 (with neutral, triple rocker)",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiZigbeeOTA(),
            m.deviceEndpoints({endpoints: {left: 1, center: 2, right: 3}}),
            lumiOnOff({powerOutageMemory: "binary", operationMode: true, endpointNames: ["left", "center", "right"]}),
            lumiLedDisabledNight(),
            lumiFlipIndicatorLight(),
            lumiAction({
                actionLookup: {single: 1, double: 2},
                buttonLookup: {
                    left: 41,
                    center: 42,
                    right: 43,
                    left_center: 51,
                    left_right: 52,
                    center_right: 53,
                    all: 61,
                },
            }),
            lumiElectricityMeter(),
            lumiPreventReset(),
        ],
    },
    {
        zigbeeModel: ["lumi.sens", "lumi.sensor_ht"],
        model: "WSDCGQ01LM",
        vendor: "Xiaomi",
        whiteLabel: [
            {vendor: "Xiaomi", model: "YTC4042GL"},
            {vendor: "Xiaomi", model: "YTC4007CN"},
            {vendor: "Xiaomi", model: "YTC4018CN"},
        ],
        description: "Mi temperature and humidity sensor",
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        fromZigbee: [lumi.fromZigbee.lumi_basic, lumi.fromZigbee.lumi_temperature, fz.humidity],
        toZigbee: [],
        exposes: [e.battery(), e.temperature(), e.humidity(), e.battery_voltage()],
        extend: [m.quirkCheckinInterval("1_HOUR")],
    },
    {
        zigbeeModel: ["lumi.weather"],
        model: "WSDCGQ11LM",
        vendor: "Aqara",
        description: "Temperature and humidity sensor",
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        fromZigbee: [lumi.fromZigbee.lumi_basic, lumi.fromZigbee.lumi_temperature, fz.humidity, fz.pressure],
        toZigbee: [],
        exposes: [e.battery(), e.temperature(), e.humidity(), e.pressure(), e.battery_voltage()],
        extend: [m.quirkCheckinInterval("1_HOUR"), m.forcePowerSource({powerSource: "Battery"})],
    },
    {
        zigbeeModel: ["lumi.sensor_ht.agl02"],
        model: "WSDCGQ12LM",
        vendor: "Aqara",
        version: "0.0.1",
        description: "Temperature and humidity sensor T1",
        whiteLabel: [
            {vendor: "Aqara", model: "TH-S02D"},
            {vendor: "Yandex", model: "YNDX-00523"},
        ],
        fromZigbee: [lumi.fromZigbee.lumi_specific],
        exposes: [e.device_temperature(), e.power_outage_count(false)],
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            m.temperature(),
            m.humidity(),
            m.pressure({
                reporting: {min: "10_SECONDS", max: "1_HOUR", change: 5},
                // Use the more precise scaledValue when the device reports it
                fzConvert: lumi.fromZigbee.lumi_pressure.convert,
            }),
            m.battery({
                voltage: true,
                voltageReporting: true,
                // Device doesn't support batteryPercentageRemaining, percentage is calculated from voltage
                // https://github.com/Koenkk/zigbee-herdsman-converters/issues/13759
                percentageReporting: false,
                voltageToPercentage: {min: 2850, max: 3000},
            }),
            m.quirkCheckinInterval("1_HOUR"),
            lumiZigbeeOTA(),
        ],
    },
    {
        zigbeeModel: ["lumi.sensor_motion"],
        model: "RTCGQ01LM",
        vendor: "Xiaomi",
        whiteLabel: [
            {vendor: "Xiaomi", model: "YTC4041GL"},
            {vendor: "Xiaomi", model: "YTC4004CN"},
            {vendor: "Xiaomi", model: "YTC4016CN"},
            {vendor: "Xiaomi", model: "ZHTZ02LM"},
        ],
        description: "Mi motion sensor",
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        fromZigbee: [lumi.fromZigbee.lumi_basic, fz.occupancy_with_timeout],
        toZigbee: [],
        exposes: [e.battery(), e.occupancy(), e.battery_voltage(), e.power_outage_count(false)],
        extend: [m.quirkCheckinInterval("1_HOUR")],
    },
    {
        zigbeeModel: ["lumi.sensor_motion.aq2"],
        model: "RTCGQ11LM",
        vendor: "Aqara",
        description: "Motion sensor",
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        fromZigbee: [lumi.fromZigbee.lumi_basic, fz.occupancy_with_timeout, lumi.fromZigbee.lumi_illuminance],
        toZigbee: [],
        exposes: [e.battery(), e.occupancy(), e.device_temperature(), e.battery_voltage(), e.illuminance(), e.power_outage_count(false)],
        extend: [m.quirkCheckinInterval("1_HOUR")],
    },
    {
        zigbeeModel: ["lumi.motion.agl02"],
        model: "RTCGQ12LM",
        vendor: "Aqara",
        description: "Motion sensor T1",
        whiteLabel: [{vendor: "Yandex", model: "YNDX-00522"}],
        fromZigbee: [lumi.fromZigbee.lumi_occupancy_illuminance, lumi.fromZigbee.lumi_specific, fz.battery],
        toZigbee: [lumi.toZigbee.lumi_detection_interval],
        exposes: [
            e.occupancy(),
            e.illuminance(),
            e
                .numeric("detection_interval", ea.ALL)
                .withValueMin(2)
                .withValueMax(65535)
                .withUnit("s")
                .withDescription("Time interval for detecting actions"),
            e.device_temperature(),
            e.battery(),
            e.battery_voltage(),
            e.power_outage_count(false),
        ],
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await endpoint.read("genPowerCfg", ["batteryVoltage"]);
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0102], {manufacturerCode: manufacturerCode});
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), m.quirkCheckinInterval("1_HOUR"), lumiZigbeeOTA()],
    },
    {
        zigbeeModel: ["lumi.motion.agl04"],
        model: "RTCGQ13LM",
        vendor: "Aqara",
        description: "High precision motion sensor",
        fromZigbee: [lumi.fromZigbee.lumi_occupancy, lumi.fromZigbee.lumi_specific, fz.battery],
        toZigbee: [lumi.toZigbee.lumi_detection_interval, lumi.toZigbee.lumi_motion_sensitivity],
        exposes: [
            e.occupancy(),
            e.enum("motion_sensitivity", ea.ALL, ["low", "medium", "high"]),
            e
                .numeric("detection_interval", ea.ALL)
                .withValueMin(2)
                .withValueMax(65535)
                .withUnit("s")
                .withDescription("Time interval for detecting actions"),
            e.device_temperature(),
            e.battery(),
            e.battery_voltage(),
            e.power_outage_count(false),
        ],
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await endpoint.read("genPowerCfg", ["batteryVoltage"]);
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0102], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x010c], {manufacturerCode: manufacturerCode});
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), m.quirkCheckinInterval("1_HOUR"), lumiZigbeeOTA()],
    },
    {
        zigbeeModel: ["lumi.motion.ac02"],
        model: "RTCGQ14LM",
        vendor: "Aqara",
        whiteLabel: [{vendor: "Aqara", model: "MS-S02"}],
        description: "Motion sensor P1",
        fromZigbee: [lumi.fromZigbee.lumi_occupancy_illuminance, lumi.fromZigbee.lumi_specific, fz.battery],
        toZigbee: [lumi.toZigbee.lumi_detection_interval, lumi.toZigbee.lumi_motion_sensitivity, lumi.toZigbee.lumi_trigger_indicator],
        exposes: [
            e.occupancy(),
            e.illuminance(),
            e
                .motion_sensitivity_select(["low", "medium", "high"])
                .withDescription("Select motion sensitivity to use. Press pairing button right before changing this otherwise it will fail."),
            e
                .detection_interval()
                .withDescription("Time interval between action detection. Press pairing button right before changing this otherwise it will fail."),
            e
                .trigger_indicator()
                .withDescription(
                    "When this option is enabled then " +
                        "blue LED will blink once when motion is detected. " +
                        "Press pairing button right before changing this otherwise it will fail.",
                ),
            e.device_temperature(),
            e.battery(),
            e.battery_voltage(),
        ],
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await endpoint.read("genPowerCfg", ["batteryVoltage"]);
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0102], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x010c], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0152], {manufacturerCode: manufacturerCode});
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), m.quirkCheckinInterval("1_HOUR"), lumiZigbeeOTA()],
    },
    {
        zigbeeModel: ["lumi.motion.acn001"],
        model: "RTCGQ15LM",
        vendor: "Aqara",
        description: "Motion sensor E1",
        fromZigbee: [lumi.fromZigbee.lumi_occupancy_illuminance, lumi.fromZigbee.lumi_specific, fz.battery],
        toZigbee: [lumi.toZigbee.lumi_detection_interval],
        exposes: [
            e.occupancy(),
            e.illuminance(),
            e
                .numeric("detection_interval", ea.ALL)
                .withValueMin(2)
                .withValueMax(65535)
                .withUnit("s")
                .withDescription("Time interval for detecting actions"),
            e.device_temperature(),
            e.battery(),
            e.battery_voltage(),
            e.power_outage_count(false),
        ],
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await endpoint.read("genPowerCfg", ["batteryVoltage"]);
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0102], {manufacturerCode: manufacturerCode});
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), m.quirkCheckinInterval("1_HOUR"), lumiZigbeeOTA()],
    },
    {
        zigbeeModel: ["lumi.motion.ac01"],
        model: "RTCZCGQ11LM",
        vendor: "Aqara",
        description: "Presence sensor FP1",
        fromZigbee: [lumi.fromZigbee.lumi_specific, lumi.fromZigbee.lumi_presence_region_events],
        toZigbee: [
            lumi.toZigbee.lumi_presence,
            lumi.toZigbee.lumi_monitoring_mode,
            lumi.toZigbee.lumi_approach_distance,
            lumi.toZigbee.lumi_motion_sensitivity,
            lumi.toZigbee.lumi_reset_nopresence_status,
            lumi.toZigbee.lumi_presence_region_upsert,
            lumi.toZigbee.lumi_presence_region_delete,
        ],
        exposes: [
            e.presence().withAccess(ea.STATE_GET),
            e.device_temperature(),
            e.power_outage_count(),
            e
                .enum("presence_event", ea.STATE, ["enter", "leave", "left_enter", "right_leave", "right_enter", "left_leave", "approach", "away"])
                .withDescription('Presence events: "enter", "leave", "left_enter", "right_leave", "right_enter", "left_leave", "approach", "away"'),
            e
                .enum("monitoring_mode", ea.ALL, ["undirected", "left_right"])
                .withDescription("Monitoring mode with or without considering right and left sides"),
            e.enum("approach_distance", ea.ALL, ["far", "medium", "near"]).withDescription("The distance at which the sensor detects approaching"),
            e
                .enum("motion_sensitivity", ea.ALL, ["low", "medium", "high"])
                .withDescription("Different sensitivities means different static human body recognition rate and response speed of occupied"),
            e.enum("reset_nopresence_status", ea.SET, [""]).withDescription("Reset the status of no presence"),
            e
                .enum("action", ea.STATE, ["region_*_enter", "region_*_leave", "region_*_occupied", "region_*_unoccupied"])
                .withDescription(
                    'Most recent region event. Event template is "region_<REGION_ID>_<EVENT_TYPE>", ' +
                        'where <REGION_ID> is region number (1-10), <EVENT_TYPE> is one of "enter", "leave", "occupied", "unoccupied". ' +
                        '"enter" / "leave" events are usually triggered first, followed by "occupied" / "unoccupied" after a couple of seconds.',
                ),
            e
                .text("configured_regions", ea.STATE)
                .withDescription(
                    "Region definitions written through Zigbee2MQTT. " +
                        "This is a Zigbee2MQTT-side cache and may not include regions configured by another gateway.",
                ),
            e
                .composite("region_upsert", "region_upsert", ea.SET)
                .withDescription(
                    "Definition of a new region to be added (or replace existing one). " +
                        "Creating or modifying a region requires you to define which zones of a 7x4 detection grid " +
                        "should be active for that zone. Regions can overlap, meaning that a zone can be defined " +
                        'in more than one region (eg. "zone x = 1 & y = 1" can be added to region 1 & 2). ' +
                        '"Zone x = 1 & y = 1" is the nearest zone on the right (from sensor\'s perspective, along the detection path).',
                )
                .withFeature(
                    e
                        .numeric("region_id", ea.SET)
                        .withValueMin(lumi.presence.constants.region_config_regionId_min)
                        .withValueMax(lumi.presence.constants.region_config_regionId_max),
                )
                .withFeature(
                    e
                        .list(
                            "zones",
                            ea.SET,
                            e
                                .composite("Zone position", "zone_position", ea.SET)
                                .withFeature(
                                    e
                                        .numeric("x", ea.SET)
                                        .withValueMin(lumi.presence.constants.region_config_zoneX_min)
                                        .withValueMax(lumi.presence.constants.region_config_zoneX_max),
                                )
                                .withFeature(
                                    e
                                        .numeric("y", ea.SET)
                                        .withValueMin(lumi.presence.constants.region_config_zoneY_min)
                                        .withValueMax(lumi.presence.constants.region_config_zoneY_max),
                                ),
                        )
                        .withDescription('list of dictionaries in the format {"x": 1, "y": 1}, {"x": 2, "y": 1}'),
                ),
            e
                .composite("region_delete", "region_delete", ea.SET)
                .withDescription("Region definition to be deleted from the device.")
                .withFeature(
                    e
                        .numeric("region_id", ea.SET)
                        .withValueMin(lumi.presence.constants.region_config_regionId_min)
                        .withValueMax(lumi.presence.constants.region_config_regionId_max),
                ),
        ],
        configure: async (device, coordinatorEndpoint) => {
            device.softwareBuildID = `${device.applicationVersion}`;
            device.save();

            const endpoint = device.getEndpoint(1);
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x010c], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0142], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0144], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0146], {manufacturerCode: manufacturerCode});
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA()],
    },
    {
        zigbeeModel: ["lumi.sensor_occupy.agl1"],
        model: "FP1E",
        vendor: "Aqara",
        description: "Presence sensor",
        fromZigbee: [lumi.fromZigbee.lumi_specific],
        toZigbee: [lumi.toZigbee.lumi_motion_sensitivity],
        exposes: [
            e.device_temperature(),
            e.power_outage_count(),
            e.motion_sensitivity_select(["low", "medium", "high"]).withDescription("Select motion sensitivity to use."),
        ],
        ota: true,
        configure: async (device, coordinatorEndpoint) => {
            // Retrieve motion sensitivity value
            const endpoint = device.getEndpoint(1);
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x010c], {manufacturerCode: manufacturerCode});
        },
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiZigbeeOTA(),
            lumi.lumiModernExtend.fp1ePresence(),
            lumi.lumiModernExtend.fp1eMovement(),
            lumi.lumiModernExtend.fp1eTargetDistance(),
            lumi.lumiModernExtend.fp1eDetectionRange(),
            lumi.lumiModernExtend.fp1eSpatialLearning(),
            lumi.lumiModernExtend.fp1eRestartDevice(),
            m.identify(),

            lumi.lumiModernExtend.fp1eAIInterference(),
            lumi.lumiModernExtend.fp1eAdaptiveSensitivity(),
        ],
    },
    {
        zigbeeModel: ["lumi.sensor_magnet"],
        model: "MCCGQ01LM",
        vendor: "Xiaomi",
        whiteLabel: [
            {vendor: "Xiaomi", model: "YTC4039GL"},
            {vendor: "Xiaomi", model: "YTC4005CN"},
            {vendor: "Xiaomi", model: "YTC4015CN"},
            {vendor: "Xiaomi", model: "ZHTZ02LM"},
        ],
        description: "Mi door and window sensor",
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        fromZigbee: [lumi.fromZigbee.lumi_basic, lumi.fromZigbee.lumi_contact],
        toZigbee: [],
        exposes: [e.battery(), e.contact(), e.battery_voltage(), e.power_outage_count(false)],
        extend: [m.quirkCheckinInterval("1_HOUR")],
    },
    {
        zigbeeModel: ["lumi.sensor_magnet.aq2"],
        model: "MCCGQ11LM",
        vendor: "Aqara",
        description: "Door and window sensor",
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        fromZigbee: [lumi.fromZigbee.lumi_basic, lumi.fromZigbee.lumi_contact],
        toZigbee: [],
        exposes: [e.battery(), e.contact(), e.device_temperature(), e.battery_voltage(), e.power_outage_count(false), e.trigger_count()],
        extend: [m.quirkCheckinInterval("1_HOUR"), m.forcePowerSource({powerSource: "Battery"}), m.identify({isSleepy: true})],
    },
    {
        zigbeeModel: ["lumi.sensor_wleak.aq1"],
        model: "SJCGQ11LM",
        vendor: "Aqara",
        description: "Water leak sensor",
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        fromZigbee: [lumi.fromZigbee.lumi_basic],
        toZigbee: [],
        exposes: [e.battery(), e.battery_voltage(), e.device_temperature(), e.power_outage_count(false), e.trigger_count()],
        extend: [m.quirkCheckinInterval("1_HOUR"), m.iasZoneAlarm({zoneType: "water_leak", zoneAttributes: ["alarm_1", "battery_low"]})],
    },
    {
        zigbeeModel: ["lumi.flood.agl02\tF\x01"],
        model: "SJCGQ12LM-ES",
        vendor: "Aqara",
        description: "Water leak sensor T1 engineering test version (no specific battery percentage support, not compatible with Aqara Home app)",
        extend: [m.iasZoneAlarm({zoneType: "water_leak", zoneAttributes: ["alarm_1", "battery_low"]})],
    },
    {
        zigbeeModel: ["lumi.flood.agl02"],
        model: "SJCGQ12LM",
        vendor: "Aqara",
        description: "Water leak sensor T1",
        whiteLabel: [
            {vendor: "Aqara", model: "WL-S02D"},
            {vendor: "Yandex", model: "YNDX-00521"},
        ],
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        fromZigbee: [lumi.fromZigbee.lumi_basic, fz.ias_water_leak_alarm_1, lumi.fromZigbee.lumi_specific],
        toZigbee: [],
        exposes: [e.battery(), e.water_leak(), e.battery_low(), e.tamper(), e.battery_voltage()],
        version: "0.0.1",
        configure: async (device, coordinatorEndpoint) => {
            await ensureLumiIasEnrollment(device.getEndpoint(1), coordinatorEndpoint);
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), m.quirkCheckinInterval("1_HOUR"), lumiZigbeeOTA()],
    },
    {
        zigbeeModel: ["lumi.sensor_cube", "lumi.sensor_cube.aqgl01"],
        model: "MFKZQ01LM",
        vendor: "Aqara",
        description: "Cube",
        whiteLabel: [{vendor: "Xiaomi", model: "MFKZQ01LM"}],
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        fromZigbee: [lumi.fromZigbee.lumi_basic, lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_action_analog],
        exposes: [
            e.battery(),
            e.battery_voltage(),
            e.angle("action_angle"),
            e.device_temperature(),
            e.power_outage_count(false),
            e.cube_side("action_from_side"),
            e.cube_side("action_side"),
            e.cube_side("action_to_side"),
            e.cube_side("side"),
            e.action(["shake", "throw", "wakeup", "fall", "tap", "slide", "flip180", "flip90", "rotate_left", "rotate_right"]),
        ],
        toZigbee: [],
        extend: [m.quirkCheckinInterval("1_HOUR")],
    },
    {
        zigbeeModel: ["lumi.plug"],
        model: "ZNCZ02LM",
        description: "Mi smart plug",
        vendor: "Xiaomi",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_power, lumi.fromZigbee.lumi_basic, fz.ignore_occupancy_report, fz.ignore_illuminance_report],
        toZigbee: [tz.on_off, lumi.toZigbee.lumi_switch_power_outage_memory, lumi.toZigbee.lumi_power],
        exposes: [e.switch(), e.power().withAccess(ea.STATE_GET), e.energy(), e.device_temperature(), e.power_outage_memory()],
        extend: [lumiZigbeeOTA()],
    },
    {
        zigbeeModel: ["lumi.plug.mitw01"],
        model: "ZNCZ03LM",
        description: "Mi smart plug TW",
        vendor: "Xiaomi",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_power, lumi.fromZigbee.lumi_basic, fz.ignore_occupancy_report, fz.ignore_illuminance_report],
        toZigbee: [tz.on_off, lumi.toZigbee.lumi_power],
        exposes: [e.switch(), e.power().withAccess(ea.STATE_GET), e.energy(), e.device_temperature().withAccess(ea.STATE), e.voltage()],
    },
    {
        zigbeeModel: ["lumi.plug.mmeu01"],
        model: "ZNCZ04LM",
        description: "Mi smart plug EU",
        vendor: "Xiaomi",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_power, lumi.fromZigbee.lumi_specific, fz.ignore_occupancy_report, fz.ignore_illuminance_report],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_power,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            lumi.toZigbee.lumi_auto_off,
            lumi.toZigbee.lumi_led_disabled_night,
            lumi.toZigbee.lumi_overload_protection,
        ],
        exposes: [
            e.switch(),
            e.power().withAccess(ea.STATE_GET),
            e.energy(),
            e.device_temperature().withAccess(ea.STATE),
            e.voltage(),
            e.current(),
            e.consumer_connected(),
            e.led_disabled_night(),
            e.power_outage_memory(),
            e.auto_off(20),
            e.overload_protection(100, 2300),
        ],
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA()],
    },
    {
        zigbeeModel: ["lumi.plug.maus01"],
        model: "ZNCZ12LM",
        description: "Smart plug US",
        vendor: "Aqara",
        fromZigbee: [
            fz.on_off,
            lumi.fromZigbee.lumi_power,
            lumi.fromZigbee.lumi_specific,
            lumi.fromZigbee.lumi_basic,
            fz.ignore_occupancy_report,
            fz.ignore_illuminance_report,
        ],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_power,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            lumi.toZigbee.lumi_auto_off,
            lumi.toZigbee.lumi_led_disabled_night,
            lumi.toZigbee.lumi_overload_protection,
        ],
        exposes: [
            e.switch(),
            e.power().withAccess(ea.STATE_GET),
            e.energy(),
            e.device_temperature().withAccess(ea.STATE),
            e.voltage(),
            e.current(),
            e.consumer_connected(),
            e.led_disabled_night(),
            e.power_outage_memory(),
            e.auto_off(20),
            e.overload_protection(100, 2300),
        ],
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA()],
    },
    {
        zigbeeModel: ["lumi.plug.maeu01"],
        model: "SP-EUC01",
        description: "Smart plug EU",
        vendor: "Aqara",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiSetEventMode(),
            m.forceDeviceType({type: "Router"}),
            lumiZigbeeOTA(),
            m.poll({
                // This device doesn't support temperature reporting.
                // Therefore we read the temperature every 30 min.
                key: "interval",
                defaultIntervalSeconds: 30 * 60,
                poll: async (device) => {
                    await device.getEndpoint(1)?.read("genDeviceTempCfg", ["currentTemperature"]);
                },
            }),
        ],
        fromZigbee: [
            fz.on_off,
            lumi.fromZigbee.lumi_basic,
            fz.electrical_measurement,
            fz.metering,
            lumi.fromZigbee.lumi_specific,
            lumi.fromZigbee.lumi_power,
            fz.device_temperature,
        ],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            lumi.toZigbee.lumi_led_disabled_night,
            lumi.toZigbee.lumi_overload_protection,
            lumi.toZigbee.lumi_auto_off,
            lumi.toZigbee.lumi_socket_button_lock,
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff"]);
            await reporting.onOff(endpoint);

            // Not all plugs support electricity measurements:
            // - https://github.com/Koenkk/zigbee2mqtt/issues/6861
            // - https://github.com/Koenkk/zigbee-herdsman-converters/issues/1050#issuecomment-673111969
            // Voltage and current are not supported:
            // - https://github.com/Koenkk/zigbee-herdsman-converters/issues/1050
            try {
                await reporting.bind(endpoint, coordinatorEndpoint, ["haElectricalMeasurement"]);
                await endpoint.read("haElectricalMeasurement", ["acPowerMultiplier", "acPowerDivisor"]);
            } catch (e) {
                logger.warning(`SP-EUC01 failed to setup electricity measurements (${(e as Error).message})`, NS);
                logger.debug(`${(e as Error).stack}`, NS);
            }
            try {
                await reporting.bind(endpoint, coordinatorEndpoint, ["seMetering"]);
                await reporting.readMeteringMultiplierDivisor(endpoint);
                await reporting.currentSummDelivered(endpoint, {change: 0});
            } catch (e) {
                logger.warning(`SP-EUC01 failed to setup metering (${(e as Error).message})`, NS);
                logger.debug(`${(e as Error).stack}`, NS);
            }
        },
        exposes: [
            e.switch(),
            e.power(),
            e.energy(),
            e.power_outage_memory(),
            e.voltage(),
            e.current(),
            e.device_temperature().withDescription("Device temperature (polled every 30 min)"),
            e.consumer_connected(),
            e.led_disabled_night(),
            e.overload_protection(100, 2300),
            e.auto_off(20),
            e.button_lock(),
        ],
    },
    {
        zigbeeModel: ["lumi.plug.aq1"],
        model: "ZNCZ11LM",
        vendor: "Aqara",
        description: "Smart plug",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_power, fz.ignore_occupancy_report, lumi.fromZigbee.lumi_basic],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_power,
            lumi.toZigbee.lumi_led_disabled_night,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            lumi.toZigbee.lumi_auto_off,
        ],
        exposes: [
            e.switch(),
            e.power().withAccess(ea.STATE_GET),
            e.energy(),
            e.device_temperature(),
            e.voltage(),
            e.power_outage_memory(),
            e.led_disabled_night(),
            e.auto_off(30),
        ],
        extend: [m.customTimeResponse("2000_LOCAL")],
    },
    {
        zigbeeModel: ["lumi.ctrl_86plug", "lumi.ctrl_86plug.aq1"],
        model: "QBCZ11LM",
        description: "Smart wall outlet",
        vendor: "Aqara",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_power, lumi.fromZigbee.lumi_basic],
        toZigbee: [tz.on_off, lumi.toZigbee.lumi_switch_power_outage_memory, lumi.toZigbee.lumi_power],
        exposes: [
            e.switch(),
            e.power().withAccess(ea.STATE_GET),
            e.energy(),
            e.device_temperature().withAccess(ea.STATE),
            e.voltage(),
            e.power_outage_memory(),
        ],
        extend: [lumiZigbeeOTA()],
    },
    {
        zigbeeModel: ["lumi.plug.acn005"],
        model: "ZNQBCZ11LM",
        vendor: "Aqara",
        description: "Smart wall outlet H2 (USB)",
        fromZigbee: [lumi.fromZigbee.lumi_specific],
        toZigbee: [lumi.toZigbee.lumi_button_switch_mode],
        meta: {multiEndpoint: true, multiEndpointSkip: ["power", "energy"]},
        endpoint: () => {
            return {relay: 1, usb: 2};
        },
        exposes: [
            e
                .enum("button_switch_mode", exposes.access.ALL, ["relay", "relay_and_usb"])
                .withDescription("Control both relay and usb or only the relay with the physical switch button"),
        ],
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumi.lumiModernExtend.lumiZigbeeOTA(),
            lumi.lumiModernExtend.lumiOnOff({powerOutageMemory: "enum", endpointNames: ["relay", "usb"]}),
            lumi.lumiModernExtend.lumiLedDisabledNight(),
            lumi.lumiModernExtend.lumiPower(),
            lumi.lumiModernExtend.lumiElectricityMeter(),
            lumi.lumiModernExtend.lumiOverloadProtection(),
            lumi.lumiModernExtend.lumiButtonLock(),
        ],
    },
    {
        zigbeeModel: ["lumi.sensor_smoke"],
        model: "JTYJ-GD-01LM/BW",
        description: "Mijia Honeywell smoke detector",
        vendor: "Xiaomi",
        whiteLabel: [{vendor: "Xiaomi", model: "YTC4020RT"}],
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        fromZigbee: [lumi.fromZigbee.lumi_basic, lumi.fromZigbee.lumi_smoke],
        toZigbee: [lumi.toZigbee.lumi_sensitivity, lumi.toZigbee.lumi_selftest],
        exposes: [
            e.smoke(),
            e.battery_low(),
            e.tamper(),
            e.battery(),
            e.enum("sensitivity", ea.STATE_SET, ["low", "medium", "high"]),
            e.numeric("smoke_density", ea.STATE),
            e.enum("selftest", ea.SET, [""]),
            e.battery_voltage(),
            e.binary("test", ea.STATE, true, false).withDescription("Test mode activated"),
            e.device_temperature(),
            e.power_outage_count(false),
        ],
        extend: [m.quirkCheckinInterval("1_HOUR")],
    },
    {
        zigbeeModel: ["lumi.sensor_natgas"],
        model: "JTQJ-BF-01LM/BW",
        vendor: "Xiaomi",
        whiteLabel: [{vendor: "Xiaomi", model: "YTC4019RT"}],
        description: "Mijia Honeywell gas leak detector",
        fromZigbee: [fz.ias_gas_alarm_1, lumi.fromZigbee.lumi_gas_sensitivity, lumi.fromZigbee.lumi_gas_density],
        toZigbee: [lumi.toZigbee.lumi_sensitivity, lumi.toZigbee.lumi_selftest],
        exposes: [
            e.gas(),
            e.tamper(),
            e.enum("sensitivity", ea.STATE_SET, ["low", "medium", "high"]),
            e.numeric("gas_density", ea.STATE),
            e.enum("selftest", ea.SET, [""]),
        ],
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            m.forceDeviceType({type: "Router"}),
            m.forcePowerSource({powerSource: "Mains (single phase)"}),
        ],
    },
    {
        zigbeeModel: ["lumi.sensor_gas.acn02"],
        model: "JT-BZ-01AQ/A",
        vendor: "Aqara",
        description: "Smart natural gas detector",
        whiteLabel: [{vendor: "Aqara", model: "JT-BZ-03AQ/A"}],
        fromZigbee: [lumi.fromZigbee.lumi_specific],
        toZigbee: [
            lumi.toZigbee.lumi_alarm,
            lumi.toZigbee.lumi_density,
            lumi.toZigbee.lumi_gas_sensitivity,
            lumi.toZigbee.lumi_selftest,
            lumi.toZigbee.lumi_buzzer,
            lumi.toZigbee.lumi_buzzer_manual,
            lumi.toZigbee.lumi_linkage_alarm,
            lumi.toZigbee.lumi_state,
            lumi.toZigbee.lumi_power_outage_count,
        ],
        exposes: [
            e.gas().withAccess(ea.STATE_GET),
            e.numeric("gas_density", ea.STATE_GET).withUnit("%LEL").withDescription("Value of gas concentration"),
            e
                .enum("gas_sensitivity", ea.ALL, ["10%LEL", "15%LEL"])
                .withDescription('Gas concentration value at which an alarm is triggered ("10%LEL" is more sensitive than "15%LEL")'),
            e
                .enum("selftest", ea.SET, ["selftest"])
                .withDescription("Starts the self-test process (checking the indicator light and buzzer work properly)"),
            e.binary("test", ea.STATE, true, false).withDescription("Self-test in progress"),
            e
                .enum("buzzer", ea.SET, ["mute", "alarm"])
                .withDescription(
                    "The buzzer can be muted and alarmed manually. " +
                        'During a gas alarm, the buzzer can be manually muted for 10 minutes ("mute"), but cannot be unmuted manually ' +
                        "before this timeout expires. The buzzer cannot be pre-muted, as this function only works during a gas alarm. " +
                        'During the absence of a gas alarm, the buzzer can be manually alarmed ("alarm") and disalarmed ("mute"), ' +
                        'but for this "linkage_alarm" option must be enabled',
                ),
            e.binary("buzzer_manual_alarm", ea.STATE_GET, true, false).withDescription("Buzzer alarmed (manually)"),
            e.binary("buzzer_manual_mute", ea.STATE_GET, true, false).withDescription("Buzzer muted (manually)"),
            e
                .binary("linkage_alarm", ea.ALL, true, false)
                .withDescription(
                    "When this option is enabled and a gas " +
                        'alarm has occurred, then "linkage_alarm_state"=true, and when the gas alarm has ended or the buzzer has ' +
                        'been manually muted, then "linkage_alarm_state"=false',
                ),
            e.binary("linkage_alarm_state", ea.STATE, true, false).withDescription('"linkage_alarm" is triggered'),
            e
                .binary("state", ea.STATE_GET, "preparation", "work")
                .withDescription(
                    '"Preparation" or "work" ' +
                        '(measurement of the gas concentration value and triggering of an alarm are only performed in the "work" state)',
                ),
            e.power_outage_count().withAccess(ea.STATE_GET),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await endpoint.write<"manuSpecificLumi", ManuSpecificLumi>(
                "manuSpecificLumi",
                {331: {value: 1, type: 0x20}},
                {manufacturerCode: manufacturerCode},
            );
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x013a], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x013b], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x013d], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0126], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0139], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x010c], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x014b], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0002], {manufacturerCode: manufacturerCode});
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA()],
    },
    {
        zigbeeModel: ["lumi.sensor_smoke.acn03"],
        model: "JY-GZ-01AQ",
        vendor: "Aqara",
        description: "Smart smoke detector",
        whiteLabel: [{vendor: "Aqara", model: "JY-GZ-03AQ"}],
        fromZigbee: [lumi.fromZigbee.lumi_specific, fz.battery, fz.ias_smoke_alarm_1],
        toZigbee: [
            lumi.toZigbee.lumi_alarm,
            lumi.toZigbee.lumi_density,
            lumi.toZigbee.lumi_selftest,
            lumi.toZigbee.lumi_buzzer,
            lumi.toZigbee.lumi_buzzer_manual,
            lumi.toZigbee.lumi_heartbeat_indicator,
            lumi.toZigbee.lumi_linkage_alarm,
        ],
        ota: true,
        exposes: [
            e.smoke().withAccess(ea.STATE_GET),
            e.numeric("smoke_density", ea.STATE_GET).withDescription("Value of smoke concentration"),
            e.numeric("smoke_density_dbm", ea.STATE_GET).withUnit("dB/m").withDescription("Value of smoke concentration in dB/m"),
            e
                .enum("selftest", ea.SET, ["selftest"])
                .withDescription("Starts the self-test process (checking the indicator light and buzzer work properly)"),
            e.binary("test", ea.STATE, true, false).withDescription("Self-test in progress"),
            e
                .enum("buzzer", ea.SET, ["mute", "alarm"])
                .withDescription(
                    "The buzzer can be muted and alarmed manually. " +
                        'During a smoke alarm, the buzzer can be manually muted for 80 seconds ("mute") and unmuted ("alarm"). ' +
                        "The buzzer cannot be pre-muted, as this function only works during a smoke alarm. " +
                        'During the absence of a smoke alarm, the buzzer can be manually alarmed ("alarm") and disalarmed ("mute"), ' +
                        'but for this "linkage_alarm" option must be enabled',
                ),
            e.binary("buzzer_manual_alarm", ea.STATE_GET, true, false).withDescription("Buzzer alarmed (manually)"),
            e.binary("buzzer_manual_mute", ea.STATE_GET, true, false).withDescription("Buzzer muted (manually)"),
            e
                .binary("heartbeat_indicator", ea.ALL, true, false)
                .withDescription(
                    "When this option is enabled then in the normal monitoring state, the green indicator light flashes every 60 seconds",
                ),
            e
                .binary("linkage_alarm", ea.ALL, true, false)
                .withDescription(
                    "When this option is enabled and a smoke " +
                        'alarm has occurred, then "linkage_alarm_state"=true, and when the smoke alarm has ended or the buzzer has ' +
                        'been manually muted, then "linkage_alarm_state"=false',
                ),
            e.binary("linkage_alarm_state", ea.STATE, true, false).withDescription('"linkage_alarm" is triggered'),
            e.battery(),
            e.battery_voltage(),
            e.power_outage_count(false),
        ],
        meta: {battery: {voltageToPercentage: {min: 2475, max: 3000}}},
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await endpoint.write<"manuSpecificLumi", ManuSpecificLumi>(
                "manuSpecificLumi",
                {331: {value: 1, type: 0x20}},
                {manufacturerCode: manufacturerCode},
            );
            await endpoint.read("genPowerCfg", ["batteryVoltage"]);
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x013a], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x013b], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x013c], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x013d], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0126], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x014b], {manufacturerCode: manufacturerCode});
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), m.quirkCheckinInterval("1_HOUR"), lumiZigbeeOTA()],
    },
    {
        zigbeeModel: ["lumi.lock.v1"],
        model: "A6121",
        vendor: "Xiaomi",
        description: "Vima Smart Lock",
        fromZigbee: [lumi.fromZigbee.lumi_lock_report],
        exposes: [e.text("inserted", ea.STATE)],
        toZigbee: [],
    },
    {
        zigbeeModel: ["lumi.vibration.aq1"],
        model: "DJT11LM",
        vendor: "Aqara",
        description: "Vibration sensor",
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        fromZigbee: [lumi.fromZigbee.lumi_basic, lumi.fromZigbee.lumi_vibration_analog],
        toZigbee: [lumi.toZigbee.lumi_vibration_sensitivity],
        exposes: [
            e.battery(),
            e.device_temperature(),
            e.vibration(),
            e.action(["vibration", "tilt", "drop"]),
            e.numeric("strength", ea.STATE),
            e.numeric("sensitivity", ea.STATE_SET).withDescription("Sensitivity, 1 = highest, 21 = lowest").withValueMin(1).withValueMax(21),
            e.angle_axis("angle_x"),
            e.angle_axis("angle_y"),
            e.angle_axis("angle_z"),
            e.x_axis(),
            e.y_axis(),
            e.z_axis(),
            e.battery_voltage(),
            e.power_outage_count(false),
        ],
        extend: [m.quirkCheckinInterval("1_HOUR")],
    },
    {
        zigbeeModel: ["lumi.vibration.agl01"],
        model: "DJT12LM",
        vendor: "Aqara",
        description: "Vibration sensor T1",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiVibration(),
            // lumiMiscellaneous(),
            lumiReportInterval(),
            lumiSensitivityAdjustment(),
            lumiBattery({voltageToPercentage: {min: 2850, max: 3000}}),
            lumiZigbeeOTA(),
            m.quirkCheckinInterval("1_HOUR"),
        ],
    },
    {
        zigbeeModel: ["lumi.vibration.agl002"],
        model: "DWZTCGQ11LM",
        vendor: "Aqara",
        description: "Multi-state sensor P100",
        extend: [
            lumi.lumiModernExtend.addManuSpecificLumiCluster(),
            lumi.lumiModernExtend.lumiPreventReset(),
            lumi.lumiModernExtend.lumiBattery({
                voltageAttribute: 0x17,
                percentageAttribute: 0x18,
            }),
            lumi.lumiModernExtend.lumiZigbeeOTA(),
            m.enumLookup<"manuSpecificLumi", ManuSpecificLumi>({
                name: "device_mode",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0116, type: Zcl.DataType.UINT8},
                lookup: {door_window: 3, object: 5},
                description: "Device operating mode",
                access: "STATE_SET",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.enumLookup<"manuSpecificLumi", ManuSpecificLumi>({
                name: "door_window_type",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x01eb, type: Zcl.DataType.UINT8},
                lookup: {casement_window: 1, hopper_window: 2, composite_window: 3, hinged_door: 4},
                description: "Door/window type (applies when device_mode = door_window)",
                access: "STATE_SET",
                label: "Door/window type",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "sensitivity",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x010c, type: Zcl.DataType.UINT8},
                valueMin: 1,
                valueMax: 10,
                description: "Detection sensitivity (1 = low, 10 = high)",
                access: "STATE_SET",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "report_interval",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x01ec, type: Zcl.DataType.UINT32},
                unit: "s",
                valueMin: 5,
                valueMax: 300,
                description:
                    "Reporting interval in seconds. Also drives the device's 802.15.4 poll cadence — lower values are more responsive but reduce battery life.",
                access: "STATE_SET",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.binary<"manuSpecificLumi", ManuSpecificLumi>({
                name: "orientation_detection",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x01f0, type: Zcl.DataType.BOOLEAN},
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                description: "Enable orientation event detection (object mode, requires device button press)",
                access: "STATE_SET",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.binary<"manuSpecificLumi", ManuSpecificLumi>({
                name: "movement_detection",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x01ed, type: Zcl.DataType.BOOLEAN},
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                description: "Enable movement event detection (object mode, requires device button press)",
                access: "STATE_SET",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.binary<"manuSpecificLumi", ManuSpecificLumi>({
                name: "fall_detection",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x01d8, type: Zcl.DataType.BOOLEAN},
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                description: "Enable fall event detection (object mode, requires device button press)",
                access: "STATE_SET",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.binary<"manuSpecificLumi", ManuSpecificLumi>({
                name: "vibration_detection",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0107, type: Zcl.DataType.BOOLEAN},
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                description: "Enable vibration event detection (object mode, requires device button press)",
                access: "STATE_SET",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.binary<"manuSpecificLumi", ManuSpecificLumi>({
                name: "triple_tap_detection",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x01ef, type: Zcl.DataType.BOOLEAN},
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                description: "Enable triple-tap event detection (object mode, requires device button press)",
                access: "STATE_SET",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.enumLookup<"manuSpecificLumi", ManuSpecificLumi>({
                name: "orientation",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x01f1, type: Zcl.DataType.UINT8},
                lookup: {face_up: 1, face_down: 2, vertical: 3, tilt: 4},
                description: "Last reported orientation (relevant when action = orientation)",
                access: "STATE",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            // Primary actions on closuresDoorLock 0x0055
            m.actionEnumLookup<"closuresDoorLock", undefined>({
                cluster: "closuresDoorLock",
                attribute: {ID: 0x0055, type: Zcl.DataType.UINT16},
                actionLookup: {triple_tap: 0, movement: 1, vibration: 2, orientation: 3, fall: 4},
                extraActions: ["static"],
            }),
            // and the static-state edge on manuSpecificLumi 0x01F3, declared as an
            // extraAction above. Emits true transition only (the device does
            // report the false transition)
            lumi.lumiModernExtend.lumiStaticStateAction(),
            m.binary<"genOnOff", undefined>({
                name: "contact",
                cluster: "genOnOff",
                attribute: "onOff",
                valueOn: [false, 1],
                valueOff: [true, 0],
                description: "Door/window state (door/window mode only)",
                access: "STATE",
            }),
            m.enumLookup<"manuSpecificLumi", ManuSpecificLumi>({
                name: "device_posture",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x01ee, type: Zcl.DataType.UINT8},
                lookup: {normal: 1, abnormal: 2},
                description: "Door/window mounting orientation check — 'abnormal' if the sensor is incorrectly installed or needs calibration",
                access: "STATE",
                entityCategory: "diagnostic",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.identify({isSleepy: true}),
        ],
    },
    {
        zigbeeModel: ["lumi.curtain"],
        model: "ZNCLDJ11LM",
        description: "Curtain controller",
        vendor: "Aqara",
        fromZigbee: [lumi.fromZigbee.lumi_basic, lumi.fromZigbee.lumi_curtain_position, lumi.fromZigbee.lumi_curtain_position_tilt],
        toZigbee: [lumi.toZigbee.lumi_curtain_position_state, lumi.toZigbee.lumi_curtain_options],
        exposes: [
            e.cover_position().setAccess("state", ea.ALL),
            e.binary("running", ea.STATE, true, false).withDescription("Whether the motor is moving or not"),
            e.enum("motor_state", ea.STATE, ["stopped", "opening", "closing"]).withDescription("Motor state"),
        ],
        extend: [lumiZigbeeOTA(), lumiReadPositionOnReport("genBasic")],
    },
    {
        zigbeeModel: ["lumi.curtain.aq2"],
        model: "ZNGZDJ11LM",
        description: "Roller shade controller",
        vendor: "Aqara",
        whiteLabel: [{vendor: "Aqara", model: "SRSC-M01"}],
        fromZigbee: [lumi.fromZigbee.lumi_basic, lumi.fromZigbee.lumi_curtain_position, lumi.fromZigbee.lumi_curtain_position_tilt],
        toZigbee: [lumi.toZigbee.lumi_curtain_position_state, lumi.toZigbee.lumi_curtain_options],
        exposes: [
            e.cover_position().setAccess("state", ea.ALL),
            e.binary("running", ea.STATE, true, false).withDescription("Whether the motor is moving or not"),
        ],
        extend: [lumiZigbeeOTA()],
    },
    {
        zigbeeModel: ["lumi.curtain.vagl02"],
        model: "ZNGZDJ16LM",
        description: "Roller shade controller T1C",
        vendor: "Aqara",
        fromZigbee: [lumi.fromZigbee.lumi_basic, lumi.fromZigbee.lumi_curtain_position, lumi.fromZigbee.lumi_curtain_position_tilt],
        toZigbee: [lumi.toZigbee.lumi_curtain_position_state, lumi.toZigbee.lumi_curtain_options],
        exposes: [
            e.cover_position().setAccess("state", ea.ALL),
            e.binary("running", ea.STATE, true, false).withDescription("Whether the motor is moving or not"),
        ],
        extend: [lumiZigbeeOTA()],
    },
    {
        zigbeeModel: ["lumi.curtain.hagl04"],
        model: "ZNCLDJ12LM",
        vendor: "Aqara",
        description: "Curtain controller B1",
        fromZigbee: [
            lumi.fromZigbee.lumi_basic,
            lumi.fromZigbee.lumi_curtain_position,
            lumi.fromZigbee.lumi_curtain_position_tilt,
            lumi.fromZigbee.lumi_curtain_status,
        ],
        toZigbee: [lumi.toZigbee.lumi_curtain_position_state, lumi.toZigbee.lumi_curtain_options],
        exposes: [
            e.cover_position().setAccess("state", ea.ALL),
            e.battery(),
            e.binary("running", ea.STATE, true, false).withDescription("Whether the motor is moving or not"),
            e.enum("motor_state", ea.STATE, ["closing", "opening", "stopped"]).withDescription("The current state of the motor."),
            e.power_outage_count(),
        ],
        extend: [lumiZigbeeOTA(), lumiReadPositionOnReport("genAnalogOutput")],
    },
    {
        zigbeeModel: ["lumi.curtain.hagl07"],
        model: "ZNCLDJ14LM",
        vendor: "Aqara",
        description: "Curtain controller C2",
        fromZigbee: [
            lumi.fromZigbee.lumi_basic,
            lumi.fromZigbee.lumi_curtain_position,
            lumi.fromZigbee.lumi_curtain_status,
            lumi.fromZigbee.lumi_curtain_options,
        ],
        toZigbee: [
            lumi.toZigbee.lumi_curtain_position_state,
            lumi.toZigbee.lumi_curtain_hand_open,
            lumi.toZigbee.lumi_curtain_reverse,
            lumi.toZigbee.lumi_curtain_limits_calibration_ZNCLDJ14LM,
        ],
        exposes: [
            e.cover_position().setAccess("state", ea.ALL),
            e.binary("reverse_direction", ea.ALL, true, false).withDescription("Whether the curtain direction is inverted"),
            e.binary("hand_open", ea.ALL, true, false).withDescription("Pulling curtains by hand starts the motor"),
            e.binary("running", ea.STATE, true, false).withDescription("Whether the motor is moving or not"),
            e.enum("motor_state", ea.STATE, ["closing", "opening", "stopped"]).withDescription("The current state of the motor."),
            e.power_outage_count(),
        ],
        extend: [lumiZigbeeOTA()],
    },
    {
        zigbeeModel: ["lumi.curtain.acn04"],
        model: "ZNCLDJ01LM",
        vendor: "Aqara",
        description: "Curtain controller C3",
        toZigbee: [lumi.toZigbee.lumi_curtain_limits_calibration, lumi.toZigbee.lumi_curtain_automatic_calibration_ZNCLDJ01LM],
        exposes: [
            e.enum("limits_calibration", ea.SET, ["start", "end", "reset"]).withDescription("Calibrate the position limits"),
            e
                .enum("automatic_calibration", ea.SET, ["calibrate"])
                .withDescription("Performs an automatic calibration process similar to Aqara’s method to set curtain limits."),
        ],
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            m.windowCovering({controls: ["lift"], coverInverted: true, configureReporting: true}),
            lumiCurtainSpeed(),
            lumiCurtainManualOpenClose(),
            lumiCurtainAdaptivePullingSpeed(),
            lumiCurtainManualStop(),
            lumiCurtainReverse(),
            lumiCurtainStatus(),
            lumiCurtainLastManualOperation(),
            lumiCurtainPosition(),
            lumiCurtainTraverseTime(),
            lumiCurtainCalibrationStatus(),
            lumiCurtainCalibrated(),
            lumiCurtainIdentifyBeep(),
            m.identify(),
            lumiZigbeeOTA(),
        ],
    },
    {
        // The first converter was proposed by hippoxd91 in Koenkk/zigbee2mqtt#30985 and was closed without being merged.
        zigbeeModel: ["lumi.curtain.acn010"],
        model: "DSKDJ11LM",
        vendor: "Aqara",
        description: "Curtain motor C4",
        fromZigbee: [fzC4Position, fzC4MotorState],
        toZigbee: [tzC4Move, tzC4Position, tzC4Calibration, tzC4ReverseRight],
        exposes: [
            e.cover_position().withEndpoint("left"),
            e.cover_position().withEndpoint("right"),
            e
                .enum("calibration", ea.SET, ["start", "end", "reset"])
                .withDescription("Calibrate the position limits: start = fully open, end = fully closed")
                .withEndpoint("left"),
            e
                .enum("calibration", ea.SET, ["start", "end", "reset"])
                .withDescription("Calibrate the position limits: start = fully open, end = fully closed")
                .withEndpoint("right"),
            e.enum("motor_state", ea.STATE, ["Opening", "Closing", "Stopped", "Blocked"]).withDescription("Current motor state"),
            e
                .binary("reverse_right", ea.STATE_SET, true, false)
                .withDescription("Open, Close, and the position slider are backwards on the right motor")
                .withCategory("config"),
        ],
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            m.deviceEndpoints({endpoints: {left: 2, right: 3}}),
            lumiCurtainManualOpenClose(),
            lumiCurtainSpeed(),
            lumiCurtainCalibrated({endpointName: ["left", "right"]}),
        ],
        configure: async (device, coordinatorEndpoint) => {
            for (const endpointId of [1, 2, 3]) {
                const endpoint = device.getEndpoint(endpointId);
                if (!endpoint) continue;
                await endpoint.bind("closuresWindowCovering", coordinatorEndpoint);
                await endpoint.configureReporting("closuresWindowCovering", [
                    {
                        attribute: "currentPositionLiftPercentage",
                        minimumReportInterval: 1,
                        maximumReportInterval: 65000,
                        reportableChange: 1,
                    },
                ]);
            }
        },
    },
    {
        zigbeeModel: ["lumi.curtain.acn018"],
        model: "C200",
        vendor: "Aqara",
        description: "Curtain motor",
        toZigbee: [lumi.toZigbee.lumi_curtain_limits_calibration, lumi.toZigbee.lumi_curtain_automatic_calibration_ZNCLDJ01LM],
        exposes: [
            e.enum("limits_calibration", ea.SET, ["start", "end", "reset"]).withDescription("Calibrate the position limits"),
            e
                .enum("automatic_calibration", ea.SET, ["calibrate"])
                .withDescription("Performs an automatic calibration process similar to Aqara’s method to set curtain limits."),
        ],
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            m.windowCovering({controls: ["lift"], coverInverted: true, configureReporting: true}),
            lumiCurtainSpeed(),
            lumiCurtainManualOpenClose(),
            lumiCurtainAdaptivePullingSpeed(),
            lumiCurtainManualStop(),
            lumiCurtainReverse(),
            lumiCurtainStatus(),
            lumiCurtainLastManualOperation(),
            lumiCurtainPosition(),
            lumiCurtainTraverseTime(),
            lumiCurtainCalibrationStatus(),
            lumiCurtainCalibrated(),
            lumiCurtainIdentifyBeep(),
            m.identify(),
            lumiZigbeeOTA(),
        ],
    },
    {
        zigbeeModel: ["lumi.curtain.acn002"],
        model: "ZNJLBL01LM",
        description: "Roller shade driver E1",
        vendor: "Aqara",
        whiteLabel: [{vendor: "Aqara", model: "RSD-M01"}],
        fromZigbee: [
            lumi.fromZigbee.lumi_curtain_position,
            lumi.fromZigbee.lumi_curtain_status,
            lumi.fromZigbee.lumi_curtain_options,
            lumi.fromZigbee.lumi_specific,
        ],
        ota: true,
        toZigbee: [
            lumi.toZigbee.lumi_curtain_position_state,
            lumi.toZigbee.lumi_curtain_battery,
            lumi.toZigbee.lumi_curtain_charging_status,
            lumi.toZigbee.lumi_curtain_reverse,
        ],
        exposes: [
            e.cover_position().setAccess("state", ea.ALL),
            e.battery().withAccess(ea.STATE_GET),
            e.device_temperature(),
            e.binary("charging_status", ea.STATE_GET, true, false).withDescription("The current charging status."),
            e.binary("reverse_direction", ea.ALL, true, false).withDescription("Whether the curtain direction is inverted"),
            e.enum("motor_state", ea.STATE, ["closing", "opening", "stopped", "blocked"]).withDescription("The current state of the motor."),
            e.binary("running", ea.STATE, true, false).withDescription("Whether the motor is moving or not"),
        ],
        configure: async (device, coordinatorEndpoint) => {
            device.powerSource = "Battery";
            device.save();
            const endpoint = device.getEndpoint(1);
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x040a], {manufacturerCode: manufacturerCode});
        },
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            m.quirkAddEndpointCluster({
                endpointID: 1,
                inputClusters: ["manuSpecificLumi"],
            }),
            lumiZigbeeOTA(),
            lumiMotorSpeed(),
            lumiReadPositionOnReport("genMultistateOutput"),
        ],
    },
    {
        // 'lumi.curtain.acn003' - CN version (ZNCLBL01LM), 'lumi.curtain.agl001' - global version (CM-M01)
        zigbeeModel: ["lumi.curtain.acn003", "lumi.curtain.agl001"],
        model: "ZNCLBL01LM",
        vendor: "Aqara",
        whiteLabel: [
            {vendor: "Aqara", model: "CM-M01"},
            {vendor: "Aqara", model: "CM-M01R"},
        ],
        description: "Curtain driver E1",
        fromZigbee: [fz.battery, lumi.fromZigbee.lumi_curtain_position_tilt, lumi.fromZigbee.lumi_specific, fz.power_source],
        toZigbee: [
            lumi.toZigbee.lumi_curtain_position_state,
            lumi.toZigbee.lumi_curtain_battery_voltage,
            lumi.toZigbee.lumi_curtain_hooks_lock,
            lumi.toZigbee.lumi_curtain_hooks_state,
            lumi.toZigbee.lumi_curtain_hand_open,
            lumi.toZigbee.lumi_curtain_limits_calibration,
            tz.power_source,
            tz.battery_percentage_remaining,
        ],
        exposes: [
            e.cover_position().setAccess("state", ea.ALL),
            e.binary("hand_open", ea.ALL, true, false).withDescription("Pulling curtains by hand starts the motor"),
            e.enum("limits_calibration", ea.SET, ["start", "end", "reset"]).withDescription("Calibrate the position limits"),
            e.battery().withAccess(ea.STATE_GET),
            e.battery_voltage().withAccess(ea.STATE_GET),
            e.device_temperature(),
            e.illuminance(),
            e.action(["manual_open", "manual_close"]),
            e.enum("motor_state", ea.STATE, ["stopped", "opening", "closing", "pause"]).withDescription("Motor state"),
            e.binary("running", ea.STATE, true, false).withDescription("Whether the motor is moving or not"),
            e.enum("hooks_lock", ea.STATE_SET, ["LOCK", "UNLOCK"]).withDescription("Lock the curtain driver hooks"),
            e.enum("hooks_state", ea.STATE_GET, ["unlocked", "locked", "locking", "unlocking"]).withDescription("Hooks state"),
            e.numeric("target_position", ea.STATE).withUnit("%").withDescription("Target position"),
            e.enum("power_source", ea.STATE_GET, ["battery", "dc_source"]).withDescription("The current power source"),
            e.binary("charging", ea.STATE_GET, true, false).withDescription("The current charging state"),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            // Read correct version to replace version advertised by `genBasic` and `genOta`:
            // https://github.com/Koenkk/zigbee2mqtt/issues/15745
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x00ee], {manufacturerCode: manufacturerCode});
            await endpoint.read("genPowerCfg", ["batteryPercentageRemaining"]);
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x040b], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0428], {manufacturerCode: manufacturerCode});
            await endpoint.read("genBasic", ["powerSource"]);
            await endpoint.read("closuresWindowCovering", ["currentPositionLiftPercentage"]);
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA(), m.identify({isSleepy: true})],
    },
    {
        zigbeeModel: ["lumi.relay.c2acn01"],
        model: "LLKZMK11LM",
        vendor: "Aqara",
        description: "Dual relay module",
        fromZigbee: [lumi.fromZigbee.lumi_basic, lumi.fromZigbee.lumi_power, fz.ignore_multistate_report, fz.on_off, lumi.fromZigbee.lumi_basic_raw],
        meta: {multiEndpoint: true},
        toZigbee: [tz.on_off, lumi.toZigbee.lumi_interlock, lumi.toZigbee.lumi_power, lumi.toZigbee.lumi_switch_power_outage_memory],
        endpoint: (device) => {
            return {l1: 1, l2: 2};
        },
        exposes: [
            e.power().withAccess(ea.STATE_GET),
            e.energy(),
            e.device_temperature(),
            e.voltage(),
            e.current(),
            e.switch().withEndpoint("l1"),
            e.switch().withEndpoint("l2"),
            e.power_outage_count(false),
            e.power_outage_memory(),
            e.binary("interlock", ea.STATE_SET, true, false).withDescription("Enabling prevents both relais being on at the same time"),
        ],
        extend: [lumiZigbeeOTA(), m.forcePowerSource({powerSource: "Mains (single phase)"})],
    },
    {
        zigbeeModel: ["lumi.switch.acn047"],
        model: "LLKZMK12LM",
        vendor: "Aqara",
        whiteLabel: [{vendor: "Aqara", model: "DCM-K01"}],
        description: "Dual relay module T2",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_specific, lumi.fromZigbee.lumi_power],
        toZigbee: [tz.on_off],
        meta: {multiEndpoint: true, multiEndpointSkip: ["power", "energy"]},
        endpoint: (device) => {
            return {l1: 1, l2: 2};
        },
        exposes: [
            e.switch().withEndpoint("l1"),
            e.switch().withEndpoint("l2"),
            e.power(),
            e.current(),
            e.energy(),
            e.voltage(),
            e.device_temperature(),
        ],
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiSwitchType(),
            lumiPowerOnBehavior({lookup: {on: 0, previous: 1, off: 2, toggle: 3}}),
            lumiOperationMode({description: "Decoupled mode for 1st relay", endpointName: "l1"}),
            lumiOperationMode({description: "Decoupled mode for 2nd relay", endpointName: "l2"}),
            lumiAction({endpointNames: ["l1", "l2"]}),
            m.binary({
                name: "interlock",
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x02d0, type: 0x10},
                description: "Enabling prevents both relays being on at the same time (Interlock)",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.enumLookup({
                name: "mode",
                lookup: {power: 0, pulse: 1, dry: 3},
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0289, type: 0x20},
                description: "Work mode: Power mode, Dry mode with impulse, Dry mode",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric({
                name: "pulse_length",
                valueMin: 200,
                valueMax: 2000,
                unit: "ms",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x00eb, type: 0x21},
                description: "Impulse length in Dry mode with impulse",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            lumiZigbeeOTA(),
        ],
    },
    {
        zigbeeModel: ["lumi.lock.acn02"],
        model: "ZNMS12LM",
        description: "Smart door lock S2",
        vendor: "Aqara",
        fromZigbee: [lumi.fromZigbee.lumi_basic, lumi.fromZigbee.lumi_door_lock_report, lumi.fromZigbee.lumi_door_lock_low_battery],
        toZigbee: [],
        exposes: [
            e.battery(),
            e.battery_voltage(),
            e.battery_low(),
            e.binary("state", ea.STATE, "UNLOCK", "LOCK"),
            e.binary("reverse", ea.STATE, "UNLOCK", "LOCK"),
            e.enum("action", ea.STATE, [
                "finger_not_match",
                "password_not_match",
                "reverse_lock",
                "reverse_lock_cancel",
                "locked",
                "lock_opened",
                "finger_add",
                "finger_delete",
                "password_add",
                "password_delete",
                "lock_opened_inside",
                "lock_opened_outside",
                "ring_bell",
                "change_language_to",
                "finger_open",
                "password_open",
                "door_closed",
            ]),
        ],
        meta: {battery: {voltageToPercentage: {min: 3000, max: 4200}}},
        extend: [m.quirkCheckinInterval("1_HOUR"), lumiZigbeeOTA(), m.forceDeviceType({type: "EndDevice"})],
    },
    {
        zigbeeModel: ["lumi.lock.acn03"],
        model: "ZNMS13LM",
        description: "Smart door lock S2 Pro",
        vendor: "Aqara",
        fromZigbee: [lumi.fromZigbee.lumi_door_lock_report],
        toZigbee: [],
        exposes: [
            e.binary("state", ea.STATE, "UNLOCK", "LOCK"),
            e.binary("reverse", ea.STATE, "UNLOCK", "LOCK"),
            e.enum("action", ea.STATE, [
                "finger_not_match",
                "password_not_match",
                "reverse_lock",
                "reverse_lock_cancel",
                "locked",
                "lock_opened",
                "finger_add",
                "finger_delete",
                "password_add",
                "password_delete",
                "lock_opened_inside",
                "lock_opened_outside",
                "ring_bell",
                "change_language_to",
                "finger_open",
                "password_open",
                "door_closed",
            ]),
        ],
        extend: [m.quirkCheckinInterval("1_HOUR"), m.forceDeviceType({type: "EndDevice"})],
    },
    {
        zigbeeModel: ["lumi.lock.aq1"],
        model: "ZNMS11LM",
        description: "Smart door lock",
        vendor: "Aqara",
        fromZigbee: [lumi.fromZigbee.lumi_door_lock_report],
        toZigbee: [],
        exposes: [
            e.binary("state", ea.STATE, "UNLOCK", "LOCK"),
            e.binary("reverse", ea.STATE, "UNLOCK", "LOCK"),
            e.enum("action", ea.STATE, [
                "finger_not_match",
                "password_not_match",
                "reverse_lock",
                "reverse_lock_cancel",
                "locked",
                "lock_opened",
                "finger_add",
                "finger_delete",
                "password_add",
                "password_delete",
                "lock_opened_inside",
                "lock_opened_outside",
                "ring_bell",
                "change_language_to",
                "finger_open",
                "password_open",
                "door_closed",
            ]),
        ],
        extend: [m.quirkCheckinInterval("1_HOUR"), lumiZigbeeOTA()],
    },
    {
        zigbeeModel: ["lumi.remote.b286opcn01"],
        model: "WXCJKG11LM",
        vendor: "Aqara",
        description: "Opple wireless switch (single band)",
        fromZigbee: [
            lumi.fromZigbee.lumi_action_on,
            lumi.fromZigbee.lumi_action_off,
            fz.battery,
            lumi.fromZigbee.lumi_action_multistate,
            lumi.fromZigbee.lumi_specific,
        ],
        exposes: [
            e.battery(),
            e.battery_voltage(),
            e.action([
                "button_1_hold",
                "button_1_release",
                "button_1_single",
                "button_1_double",
                "button_1_triple",
                "button_2_hold",
                "button_2_release",
                "button_2_single",
                "button_2_double",
                "button_2_triple",
            ]),
            e
                .enum("operation_mode", ea.ALL, ["command", "event"])
                .withDescription('Operation mode, select "command" to enable bindings (wake up the device before changing modes!)'),
        ],
        toZigbee: [lumi.toZigbee.lumi_operation_mode_opple],
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), m.quirkCheckinInterval("1_HOUR")],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await endpoint.write<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", {mode: 1}, {manufacturerCode: manufacturerCode});
            await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff", "genPowerCfg"]);
        },
    },
    {
        zigbeeModel: ["lumi.remote.b486opcn01"],
        model: "WXCJKG12LM",
        vendor: "Aqara",
        description: "Opple wireless switch (double band)",
        fromZigbee: [
            lumi.fromZigbee.lumi_action_on,
            lumi.fromZigbee.lumi_action_off,
            lumi.fromZigbee.lumi_action_step,
            lumi.fromZigbee.lumi_action_step_color_temp,
            fz.battery,
            lumi.fromZigbee.lumi_action_multistate,
            lumi.fromZigbee.lumi_specific,
        ],
        exposes: [
            e.battery(),
            e.battery_voltage(),
            e.action([
                "button_1_hold",
                "button_1_release",
                "button_1_single",
                "button_1_double",
                "button_1_triple",
                "button_2_hold",
                "button_2_release",
                "button_2_single",
                "button_2_double",
                "button_2_triple",
                "button_3_hold",
                "button_3_release",
                "button_3_single",
                "button_3_double",
                "button_3_triple",
                "button_4_hold",
                "button_4_release",
                "button_4_single",
                "button_4_double",
                "button_4_triple",
            ]),
            e
                .enum("operation_mode", ea.ALL, ["command", "event"])
                .withDescription('Operation mode, select "command" to enable bindings (wake up the device before changing modes!)'),
        ],
        toZigbee: [lumi.toZigbee.lumi_operation_mode_opple],
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), m.quirkCheckinInterval("1_HOUR")],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await endpoint.write<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", {mode: 1}, {manufacturerCode: manufacturerCode});
            await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff", "genLevelCtrl", "lightingColorCtrl", "genPowerCfg"]);
        },
    },
    {
        zigbeeModel: ["lumi.remote.b686opcn01"],
        model: "WXCJKG13LM",
        vendor: "Aqara",
        description: "Opple wireless switch (triple band)",
        fromZigbee: [
            lumi.fromZigbee.lumi_action_on,
            lumi.fromZigbee.lumi_action_off,
            lumi.fromZigbee.lumi_action_step,
            lumi.fromZigbee.lumi_action_move,
            lumi.fromZigbee.lumi_action_stop,
            lumi.fromZigbee.lumi_action_step_color_temp,
            lumi.fromZigbee.lumi_action_move_color_temp,
            fz.battery,
            lumi.fromZigbee.lumi_action_multistate,
            lumi.fromZigbee.lumi_specific,
        ],
        exposes: [
            e.battery(),
            e.battery_voltage(),
            e.action([
                "button_1_hold",
                "button_1_release",
                "button_1_single",
                "button_1_double",
                "button_1_triple",
                "button_2_hold",
                "button_2_release",
                "button_2_single",
                "button_2_double",
                "button_2_triple",
                "button_3_hold",
                "button_3_release",
                "button_3_single",
                "button_3_double",
                "button_3_triple",
                "button_4_hold",
                "button_4_release",
                "button_4_single",
                "button_4_double",
                "button_4_triple",
                "button_5_hold",
                "button_5_release",
                "button_5_single",
                "button_5_double",
                "button_5_triple",
                "button_6_hold",
                "button_6_release",
                "button_6_single",
                "button_6_double",
                "button_6_triple",
            ]),
            e
                .enum("operation_mode", ea.ALL, ["command", "event"])
                .withDescription('Operation mode, select "command" to enable bindings (wake up the device before changing modes!)'),
            e.power_outage_count(false),
        ],
        toZigbee: [lumi.toZigbee.lumi_operation_mode_opple],
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), m.quirkCheckinInterval("1_HOUR")],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await endpoint.write<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", {mode: 1}, {manufacturerCode: manufacturerCode});
            await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff", "genLevelCtrl", "lightingColorCtrl", "genPowerCfg"]);
        },
    },
    {
        zigbeeModel: ["lumi.sen_ill.mgl01"],
        model: "GZCGQ01LM",
        vendor: "Xiaomi",
        whiteLabel: [{vendor: "Xiaomi", model: "YTC4043GL"}],
        description: "Mi light sensor",
        fromZigbee: [fz.battery, lumi.fromZigbee.lumi_specific],
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), m.quirkCheckinInterval("1_HOUR"), m.illuminance()],
        exposes: [e.battery(), e.battery_voltage()],
    },
    {
        zigbeeModel: ["lumi.light.acn128"],
        model: "TDL01LM",
        vendor: "Aqara",
        description: "Spotlight T3",
        whiteLabel: [
            {vendor: "Aqara", model: "MZSD11LM"},
            {vendor: "Aqara", model: "MZSD12LM"},
            {vendor: "Aqara", model: "MZTD11LM"},
        ],
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiZigbeeOTA(),
            lumiLight({
                color: false,
                colorTemp: true,
                colorTempRange: [166, 370],
                powerOutageMemory: "enum",
                levelConfig: {features: ["on_transition_time", "off_transition_time", "on_level"]},
            }),
            m.numeric({
                name: "min_brightness",
                valueMin: 0,
                valueMax: 99,
                unit: "%",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0515, type: 0x20},
                description: "Minimum brightness level",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric({
                name: "max_brightness",
                valueMin: 1,
                valueMax: 100,
                unit: "%",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0516, type: 0x20},
                description: "Maximum brightness level",
                zigbeeCommandOptions: {manufacturerCode},
            }),
        ],
    },
    {
        zigbeeModel: ["lumi.light.rgbac1"],
        model: "ZNTGMK11LM",
        vendor: "Aqara",
        description: "Smart RGBW light controller",
        extend: [m.light({colorTemp: {range: undefined}, color: {modes: ["xy", "hs"]}}), lumiZigbeeOTA()],
    },
    {
        zigbeeModel: ["lumi.light.cwacn1"],
        model: "ZNTGMK12LM",
        vendor: "Aqara",
        description: "Smart color temperature light controller",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiLight({colorTemp: true, powerOutageCount: true, deviceTemperature: true}),
            lumiZigbeeOTA(),
        ],
    },
    {
        zigbeeModel: ["lumi.light.cbacn1"],
        model: "HLQDQ01LM",
        vendor: "Aqara",
        description: "Smart LED controller",
        extend: [m.light(), lumiZigbeeOTA()],
    },
    {
        zigbeeModel: ["lumi.light.acn004"],
        model: "SSWQD02LM",
        vendor: "Aqara",
        description: "Smart dimmer controller T1 Pro",
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA(), lumiLight({colorTemp: true, powerOutageMemory: "switch"})],
    },
    {
        zigbeeModel: ["lumi.dimmer.acn003"],
        model: "ZNDDQDQ11LM",
        vendor: "Aqara",
        description: "T1 light strip controller",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumi.lumiModernExtend.lumiLight({colorTemp: true, colorTempRange: [154, 370], color: false, powerOutageMemory: "enum"}),
            m.identify(),
            m.forcePowerSource({powerSource: "Mains (single phase)"}),
            lumi.lumiModernExtend.lumiZigbeeOTA(),
            lumi.lumiModernExtend.lumiDimmingRangeMin(),
            lumi.lumiModernExtend.lumiDimmingRangeMax(),
            lumi.lumiModernExtend.lumiOffOnDuration(),
            lumi.lumiModernExtend.lumiOnOffDuration(),
            lumi.lumiModernExtend.lumiTransitionCurveCurvature(),
        ],
    },
    {
        zigbeeModel: ["lumi.dimmer.acn004"],
        model: "ZNDDQDQ12LM",
        vendor: "Aqara",
        description: "T1 light strip controller",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumi.lumiModernExtend.lumiLight({colorTemp: true, colorTempRange: [154, 370], color: false, powerOutageMemory: "enum"}),
            m.identify(),
            m.forcePowerSource({powerSource: "Mains (single phase)"}),
            lumi.lumiModernExtend.lumiZigbeeOTA(),
            lumi.lumiModernExtend.lumiDimmingRangeMin(),
            lumi.lumiModernExtend.lumiDimmingRangeMax(),
            lumi.lumiModernExtend.lumiOffOnDuration(),
            lumi.lumiModernExtend.lumiOnOffDuration(),
            lumi.lumiModernExtend.lumiTransitionCurveCurvature(),
        ],
    },
    {
        zigbeeModel: ["lumi.dimmer.acn005"],
        model: "ZNDDQDQ13LM",
        vendor: "Aqara",
        description: "T1 light strip controller",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumi.lumiModernExtend.lumiLight({colorTemp: true, colorTempRange: [154, 370], color: false, powerOutageMemory: "enum"}),
            m.identify(),
            m.forcePowerSource({powerSource: "Mains (single phase)"}),
            lumi.lumiModernExtend.lumiZigbeeOTA(),
            lumi.lumiModernExtend.lumiDimmingRangeMin(),
            lumi.lumiModernExtend.lumiDimmingRangeMax(),
            lumi.lumiModernExtend.lumiOffOnDuration(),
            lumi.lumiModernExtend.lumiOnOffDuration(),
            lumi.lumiModernExtend.lumiTransitionCurveCurvature(),
        ],
    },
    {
        zigbeeModel: ["lumi.light.acn026", "lumi.light.acn024", "lumi.light.acn025", "lumi.light.acn023"],
        model: "SSWQD03LM",
        vendor: "Aqara",
        description: "Spotlight T2",
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA(), lumiLight({colorTemp: true, powerOutageMemory: "switch"})],
    },
    {
        zigbeeModel: ["lumi.light.acn037"],
        model: "GDSD12LM",
        vendor: "Aqara",
        description: "Track light V1",
        whiteLabel: [{vendor: "Aqara", model: "GDGSD13LM", description: "Track grille light V1 (12-head)"}],
        extend: [m.light({colorTemp: {range: [166, 370]}}), m.electricityMeter(), m.identify()],
    },
    {
        zigbeeModel: ["lumi.light.acn036"],
        model: "SSWQDYH02",
        vendor: "Aqara",
        description: "Spotlight V1",
        whiteLabel: [
            {vendor: "Aqara", model: "ZNSD01LM"},
            {vendor: "Aqara", model: "ZNSD02LM"},
            {vendor: "Aqara", model: "ZNSD03LM"},
        ],
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiZigbeeOTA(),
            lumiLight({
                color: false,
                colorTemp: true,
                colorTempRange: [166, 370],
                powerOutageMemory: "enum",
                levelConfig: {features: ["on_transition_time", "off_transition_time", "on_level"]},
            }),
            m.numeric({
                name: "min_brightness",
                valueMin: 0,
                valueMax: 99,
                unit: "%",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0515, type: 0x20},
                description: "Minimum brightness level",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric({
                name: "max_brightness",
                valueMin: 1,
                valueMax: 100,
                unit: "%",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0516, type: 0x20},
                description: "Maximum brightness level",
                zigbeeCommandOptions: {manufacturerCode},
            }),
        ],
    },
    {
        zigbeeModel: ["lumi.light.acn040"],
        model: "SSWQD22LM",
        vendor: "Aqara",
        description: "Spotlight T2 Pro",
        whiteLabel: [
            {vendor: "Aqara", model: "ZNSD07LM"},
            {vendor: "Aqara", model: "ZNSD08LM"},
            {vendor: "Aqara", model: "ZNSD09LM"},
            {vendor: "Aqara", model: "ZNSD10LM"},
        ],
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiZigbeeOTA(),
            lumiLight({
                color: false,
                colorTemp: true,
                colorTempRange: [166, 370],
                levelConfig: {features: ["on_transition_time", "off_transition_time", "on_level"]},
            }),
            m.numeric({
                name: "min_brightness",
                valueMin: 0,
                valueMax: 99,
                unit: "%",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0515, type: 0x20},
                description: "Minimum brightness level",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric({
                name: "max_brightness",
                valueMin: 1,
                valueMax: 100,
                unit: "%",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0516, type: 0x20},
                description: "Maximum brightness level",
                zigbeeCommandOptions: {manufacturerCode},
            }),
        ],
    },
    {
        zigbeeModel: ["lumi.switch.n0agl1"],
        model: "SSM-U01",
        vendor: "Aqara",
        description: "Single switch module T1 (with neutral)",
        // Ignore energy metering reports, rely on aqara_opple: https://github.com/Koenkk/zigbee2mqtt/issues/10709
        fromZigbee: [
            fz.on_off,
            fz.device_temperature,
            lumi.fromZigbee.lumi_specific,
            fz.ignore_metering,
            fz.ignore_electrical_measurement,
            lumi.fromZigbee.lumi_power,
        ],
        exposes: [
            e.switch(),
            e.energy(),
            e.power(),
            e.device_temperature(),
            e.power_outage_memory(),
            e.power_outage_count(),
            e.switch_type(),
            e.voltage(),
            e.current(),
        ],
        toZigbee: [lumi.toZigbee.lumi_switch_type, tz.on_off, lumi.toZigbee.lumi_switch_power_outage_memory, lumi.toZigbee.lumi_led_disabled_night],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff", "genDeviceTempCfg"]);
            await reporting.onOff(endpoint);
            await reporting.deviceTemperature(endpoint);
        },
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiZigbeeOTA(),
            m.forceDeviceType({type: "Router"}),
            m.forcePowerSource({powerSource: "Mains (single phase)"}),
        ],
    },
    {
        zigbeeModel: ["lumi.switch.n0acn2"],
        model: "DLKZMK11LM",
        vendor: "Aqara",
        description: "Single switch module T1 (with neutral), CN",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_power, lumi.fromZigbee.lumi_specific],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_power,
            lumi.toZigbee.lumi_switch_type,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            lumi.toZigbee.lumi_led_disabled_night,
        ],
        exposes: [
            e.switch(),
            e.power().withAccess(ea.STATE_GET),
            e.energy(),
            e.device_temperature().withAccess(ea.STATE),
            e.voltage(),
            e.current(),
            e.power_outage_memory(),
            e.led_disabled_night(),
            e.switch_type(),
        ],
        configure: async (device, coordinatorEndpoint) => {
            await device
                .getEndpoint(1)
                .write<"manuSpecificLumi", ManuSpecificLumi>(
                    "manuSpecificLumi",
                    {mode: 1},
                    {manufacturerCode: manufacturerCode, disableResponse: true},
                );
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA(), m.forcePowerSource({powerSource: "Mains (single phase)"})],
    },
    {
        zigbeeModel: ["lumi.switch.l0agl1"],
        model: "SSM-U02",
        vendor: "Aqara",
        description: "Single switch module T1 (no neutral)",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_specific],
        exposes: [e.switch(), e.power_outage_memory(), e.switch_type(), e.power_outage_count(), e.device_temperature()],
        toZigbee: [lumi.toZigbee.lumi_switch_type, tz.on_off, lumi.toZigbee.lumi_switch_power_outage_memory],
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), m.forcePowerSource({powerSource: "Mains (single phase)"})],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff"]);
            await reporting.onOff(endpoint);
        },
    },
    {
        zigbeeModel: ["lumi.switch.l0acn1"],
        model: "DLKZMK12LM",
        vendor: "Aqara",
        description: "Single switch module T1 (no neutral), CN",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_specific],
        exposes: [e.switch(), e.power_outage_memory(), e.switch_type()],
        toZigbee: [lumi.toZigbee.lumi_switch_type, tz.on_off, lumi.toZigbee.lumi_switch_power_outage_memory],
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), m.forcePowerSource({powerSource: "Mains (single phase)"})],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff"]);
            await reporting.onOff(endpoint);
        },
    },
    {
        zigbeeModel: ["lumi.switch.n4acn4"],
        model: "ZNCJMB14LM",
        vendor: "Aqara",
        description: "Smart touch panel S1",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_smart_panel_ZNCJMB14LM],
        toZigbee: [tz.on_off, lumi.toZigbee.lumi_smart_panel_ZNCJMB14LM],
        meta: {multiEndpoint: true},
        endpoint: (device) => {
            return {left: 1, center: 2, right: 3};
        },
        exposes: [
            e.switch().withEndpoint("left"),
            e.switch().withEndpoint("center"),
            e.switch().withEndpoint("right"),
            e.binary("standby_enabled", ea.STATE_SET, true, false).withDescription("Enable standby"),
            e.enum("theme", ea.STATE_SET, ["classic", "concise"]).withDescription("Display theme"),
            e.enum("beep_volume", ea.STATE_SET, ["mute", "low", "medium", "high"]).withDescription("Beep volume"),
            e
                .numeric("lcd_brightness", ea.STATE_SET)
                .withValueMin(1)
                .withValueMax(100)
                .withUnit("%")
                .withDescription("LCD brightness (will not persist if auto-brightness is enabled)"),
            e.enum("language", ea.STATE_SET, ["chinese", "english"]).withDescription("Interface language"),
            e.enum("screen_saver_style", ea.STATE_SET, ["classic", "analog clock"]).withDescription("Screen saver style"),
            e.numeric("standby_time", ea.STATE_SET).withValueMin(0).withValueMax(65534).withUnit("s").withDescription("Display standby time"),
            e.enum("font_size", ea.STATE_SET, ["small", "medium", "large"]).withDescription("Display font size"),
            e.binary("lcd_auto_brightness_enabled", ea.STATE_SET, true, false).withDescription("Enable LCD auto brightness"),
            e.enum("homepage", ea.STATE_SET, ["scene", "feel", "thermostat", "switch"]).withDescription("Default display homepage"),
            e.binary("screen_saver_enabled", ea.STATE_SET, true, false).withDescription("Enable screen saver"),
            e
                .numeric("standby_lcd_brightness", ea.STATE_SET)
                .withValueMin(1)
                .withValueMax(100)
                .withUnit("%")
                .withDescription("Standby LCD brightness"),
            e
                .enum("available_switches", ea.STATE_SET, ["none", "1", "2", "3", "1 and 2", "1 and 3", "2 and 3", "all"])
                .withDescription("Control which switches are available in the switches screen (none disables switches screen)"),
            e
                .composite("switch_1_text_icon", "switch_1_text_icon", ea.STATE_SET)
                .withDescription("Switch 1 text and icon")
                .withFeature(e.enum("switch_1_icon", ea.STATE_SET, ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11"]).withDescription("Icon"))
                .withFeature(e.text("switch_1_text", ea.STATE_SET).withDescription("Text")),
            e
                .composite("switch_2_text_icon", "switch_2_text_icon", ea.STATE_SET)
                .withDescription("Switch 2 text and icon")
                .withFeature(e.enum("switch_2_icon", ea.STATE_SET, ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11"]).withDescription("Icon"))
                .withFeature(e.text("switch_2_text", ea.STATE_SET).withDescription("Text")),
            e
                .composite("switch_3_text_icon", "switch_3_text_icon", ea.STATE_SET)
                .withDescription("Switch 3 text and icon")
                .withFeature(e.enum("switch_3_icon", ea.STATE_SET, ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11"]).withDescription("Icon"))
                .withFeature(e.text("switch_3_text", ea.STATE_SET).withDescription("Text")),
        ],
        configure: async (device, coordinatorEndpoint) => {
            await reporting.bind(device.getEndpoint(1), coordinatorEndpoint, ["genOnOff"]);
            await reporting.bind(device.getEndpoint(2), coordinatorEndpoint, ["genOnOff"]);
            await reporting.bind(device.getEndpoint(3), coordinatorEndpoint, ["genOnOff"]);
            await reporting.onOff(device.getEndpoint(1));
            // await reporting.onOff(device.getEndpoint(2)); ToDo: Currently fails
            // await reporting.onOff(device.getEndpoint(3)); ToDo: Currently fails
        },
        extend: [lumiZigbeeOTA()],
    },
    {
        zigbeeModel: ["lumi.remote.b186acn03"],
        model: "WXKG05LM",
        vendor: "Aqara",
        description: "Wireless remote switch T1 (single rocker)",
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), m.quirkCheckinInterval("1_HOUR")],
        fromZigbee: [lumi.fromZigbee.lumi_action, lumi.fromZigbee.lumi_action_multistate, fz.battery, lumi.fromZigbee.lumi_specific],
        toZigbee: [],
        exposes: [e.action(["single", "double", "hold"]), e.battery()],
    },
    {
        zigbeeModel: ["lumi.remote.b28ac1"],
        model: "WXKG15LM",
        vendor: "Aqara",
        whiteLabel: [{vendor: "Aqara", model: "WRS-R02"}],
        description: "Wireless remote switch H1 (double rocker)",
        fromZigbee: [fz.battery, lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_specific, fz.command_toggle],
        toZigbee: [lumi.toZigbee.lumi_switch_click_mode, lumi.toZigbee.lumi_operation_mode_opple],
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}, multiEndpoint: true},
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA(), m.quirkCheckinInterval("1_HOUR"), m.identify({isSleepy: true})],
        exposes: [
            e.battery(),
            e.battery_voltage(),
            e.action([
                "single_left",
                "single_right",
                "single_both",
                "double_left",
                "double_right",
                "double_both",
                "triple_left",
                "triple_right",
                "triple_both",
                "hold_left",
                "hold_right",
                "hold_both",
            ]),
            e
                .enum("click_mode", ea.ALL, ["fast", "multi"])
                .withDescription(
                    "Click mode, fast: only supports single click which will be send immediately after clicking." +
                        "multi: supports more events like double and hold",
                ),
            e
                .enum("operation_mode", ea.ALL, ["command", "event"])
                .withDescription('Operation mode, select "command" to enable bindings (wake up the device before changing modes!)'),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint1 = device.getEndpoint(1);
            const endpoint2 = device.getEndpoint(3);
            // set "event" mode
            await endpoint1.write<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", {mode: 1}, {manufacturerCode: manufacturerCode});
            // turn on the "multiple clicks" mode, otherwise the only "single click" events.
            // if value is 1 - there will be single clicks, 2 - multiple.
            await endpoint1.write<"manuSpecificLumi", ManuSpecificLumi>(
                "manuSpecificLumi",
                {293: {value: 0x02, type: 0x20}},
                {manufacturerCode: manufacturerCode},
            );
            await reporting.bind(endpoint1, coordinatorEndpoint, ["genOnOff", "genPowerCfg"]);
            await reporting.bind(endpoint2, coordinatorEndpoint, ["genOnOff"]);
            // TODO/BUG:
            // Did not understand how to separate the left and right keys in command mode -
            // the "toggleCommand" always arrives from the first endpoint
        },
    },
    {
        zigbeeModel: ["lumi.switch.b1lc04"],
        model: "QBKG38LM",
        vendor: "Aqara",
        description: "Smart wall switch E1 (no neutral, single rocker)",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_specific],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_switch_operation_mode_opple,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            lumi.toZigbee.lumi_switch_mode_switch,
            lumi.toZigbee.lumi_flip_indicator_light,
        ],
        exposes: [
            e.switch(),
            e.power_outage_memory(),
            e.action(["single", "double"]),
            e.device_temperature(),
            e.flip_indicator_light(),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode for button"),
            e
                .enum("mode_switch", ea.ALL, ["anti_flicker_mode", "quick_mode"])
                .withDescription(
                    "Anti flicker mode can be used to solve blinking issues of some lights. Quick mode makes the device respond faster.",
                ),
        ],
        configure: async (device, coordinatorEndpoint) => {
            await device
                .getEndpoint(1)
                .write<"manuSpecificLumi", ManuSpecificLumi>(
                    "manuSpecificLumi",
                    {mode: 1},
                    {manufacturerCode: manufacturerCode, disableResponse: true},
                );
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA(), lumiPreventReset()],
    },
    {
        zigbeeModel: ["lumi.switch.b2lc04"],
        model: "QBKG39LM",
        vendor: "Aqara",
        description: "Smart wall switch E1 (no neutral, double rocker)",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_specific],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_switch_operation_mode_opple,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            lumi.toZigbee.lumi_switch_mode_switch,
            lumi.toZigbee.lumi_flip_indicator_light,
        ],
        meta: {multiEndpoint: true},
        endpoint: (device) => {
            return {left: 1, right: 2};
        },
        exposes: [
            e.switch().withEndpoint("left"),
            e.switch().withEndpoint("right"),
            e.device_temperature(),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode for left button").withEndpoint("left"),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode for right button").withEndpoint("right"),
            e
                .enum("mode_switch", ea.ALL, ["anti_flicker_mode", "quick_mode"])
                .withDescription(
                    "Anti flicker mode can be used to solve blinking issues of some lights. Quick mode makes the device respond faster.",
                ),
            e.action(["single_left", "double_left", "single_right", "double_right", "single_both", "double_both"]),
            e.power_outage_memory(),
            e.flip_indicator_light(),
        ],
        configure: async (device, coordinatorEndpoint) => {
            await device
                .getEndpoint(1)
                .write<"manuSpecificLumi", ManuSpecificLumi>(
                    "manuSpecificLumi",
                    {mode: 1},
                    {manufacturerCode: manufacturerCode, disableResponse: true},
                );
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA(), lumiPreventReset()],
    },
    {
        zigbeeModel: ["lumi.airmonitor.acn01"],
        model: "VOCKQJK11LM",
        vendor: "Aqara",
        whiteLabel: [{vendor: "Aqara", model: "AAQS-S01"}],
        description: "TVOC air quality monitor",
        fromZigbee: [fz.battery, lumi.fromZigbee.lumi_specific],
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        exposes: [e.device_temperature(), e.battery(), e.battery_voltage()],
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            m.quirkCheckinInterval("1_HOUR"),
            m.quirkAddEndpointCluster({
                endpointID: 1,
                inputClusters: ["msTemperatureMeasurement", "msRelativeHumidity", "genAnalogInput", "manuSpecificLumi"],
            }),
            lumiAirQuality(),
            lumiVoc(),
            m.temperature(),
            m.humidity(),
            lumiDisplayUnit(),
            lumiOutageCountRestoreBindReporting(),
            lumiZigbeeOTA(),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            const binds = ["genPowerCfg"];
            await reporting.bind(endpoint, coordinatorEndpoint, binds);
            await reporting.batteryVoltage(endpoint);
        },
    },
    {
        zigbeeModel: ["lumi.switch.b2nc01"],
        model: "QBKG41LM",
        vendor: "Aqara",
        description: "Smart wall switch E1 (with neutral, double rocker)",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_specific],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_switch_operation_mode_opple,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            lumi.toZigbee.lumi_flip_indicator_light,
        ],
        meta: {multiEndpoint: true},
        endpoint: (device) => {
            return {left: 1, right: 2};
        },
        exposes: [
            e.switch().withEndpoint("left"),
            e.switch().withEndpoint("right"),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode for left button").withEndpoint("left"),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode for right button").withEndpoint("right"),
            e.action(["single_left", "double_left", "single_right", "double_right", "single_both", "double_both"]),
            e.power_outage_memory(),
            e.device_temperature(),
            e.flip_indicator_light(),
        ],
        configure: async (device, coordinatorEndpoint) => {
            await device
                .getEndpoint(1)
                .write<"manuSpecificLumi", ManuSpecificLumi>(
                    "manuSpecificLumi",
                    {mode: 1},
                    {manufacturerCode: manufacturerCode, disableResponse: true},
                );
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA(), lumiPreventReset()],
    },
    {
        zigbeeModel: ["lumi.plug.macn01"],
        model: "ZNCZ15LM",
        vendor: "Aqara",
        description: "Smart plug T1, CN",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_power, lumi.fromZigbee.lumi_specific],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            lumi.toZigbee.lumi_led_disabled_night,
            lumi.toZigbee.lumi_overload_protection,
            lumi.toZigbee.lumi_socket_button_lock,
        ],
        exposes: [
            e.switch(),
            e.power().withAccess(ea.STATE),
            e.energy(),
            e.device_temperature().withAccess(ea.STATE),
            e.voltage(),
            e.current(),
            e.consumer_connected().withAccess(ea.STATE),
            e.power_outage_memory(),
            e.led_disabled_night(),
            e.button_lock(),
            e.overload_protection(100, 2500),
        ],
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA()],
    },
    {
        zigbeeModel: ["lumi.switch.b1nc01"],
        model: "QBKG40LM",
        vendor: "Aqara",
        description: "Smart wall switch E1 (with neutral, single rocker)",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_specific],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_switch_operation_mode_opple,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            lumi.toZigbee.lumi_flip_indicator_light,
        ],
        exposes: [
            e.switch(),
            e.action(["single", "double"]),
            e.power_outage_memory(),
            e.device_temperature(),
            e.flip_indicator_light(),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode"),
        ],
        configure: async (device, coordinatorEndpoint) => {
            await device
                .getEndpoint(1)
                .write<"manuSpecificLumi", ManuSpecificLumi>(
                    "manuSpecificLumi",
                    {mode: 1},
                    {manufacturerCode: manufacturerCode, disableResponse: true},
                );
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA(), lumiPreventReset()],
    },
    {
        zigbeeModel: ["lumi.remote.b1acn02"],
        model: "WXKG13LM",
        vendor: "Aqara",
        description: "Wireless mini switch T1",
        whiteLabel: [
            {vendor: "Aqara", model: "WB-R02D"},
            {vendor: "Yandex", model: "YNDX-00524"},
        ],
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        fromZigbee: [fz.battery, lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_specific],
        toZigbee: [],
        exposes: [e.battery(), e.battery_voltage(), e.action(["single", "double", "triple", "quadruple", "quintuple", "hold", "release", "many"])],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint1 = device.getEndpoint(1);
            await endpoint1.write<"manuSpecificLumi", ManuSpecificLumi>(
                "manuSpecificLumi",
                {mode: 1},
                {manufacturerCode: manufacturerCode, disableResponse: true},
            );
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), m.quirkCheckinInterval("1_HOUR"), lumiZigbeeOTA()],
    },
    {
        zigbeeModel: ["lumi.sen_ill.agl01"],
        model: "GZCGQ11LM",
        vendor: "Aqara",
        description: "Light sensor T1",
        fromZigbee: [fz.battery, lumi.fromZigbee.lumi_specific],
        toZigbee: [lumi.toZigbee.lumi_detection_period],
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        exposes: [
            e.battery(),
            e.battery_voltage(),
            e
                .numeric("detection_period", exposes.access.ALL)
                .withValueMin(1)
                .withValueMax(59)
                .withUnit("s")
                .withDescription("Time interval in seconds to report after light changes"),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await device
                .getEndpoint(1)
                .write<"manuSpecificLumi", ManuSpecificLumi>(
                    "manuSpecificLumi",
                    {mode: 1},
                    {manufacturerCode: manufacturerCode, disableResponse: true},
                );
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0000], {manufacturerCode: manufacturerCode});
        },
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            m.quirkCheckinInterval("1_HOUR"),
            lumiZigbeeOTA(),
            m.illuminance({reporting: false}),
            m.identify({isSleepy: true}),
        ],
    },
    {
        zigbeeModel: ["lumi.plug.sacn03"],
        model: "QBCZ15LM",
        vendor: "Aqara",
        description: "Smart wall outlet H1 (USB)",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_power, lumi.fromZigbee.lumi_specific],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            lumi.toZigbee.lumi_led_disabled_night,
            lumi.toZigbee.lumi_button_switch_mode,
            lumi.toZigbee.lumi_overload_protection,
            lumi.toZigbee.lumi_socket_button_lock,
        ],
        meta: {multiEndpoint: true, multiEndpointSkip: ["power", "energy"]},
        endpoint: () => {
            return {relay: 1, usb: 2};
        },
        exposes: [
            e.switch().withEndpoint("relay"),
            e.switch().withEndpoint("usb"),
            e.power().withAccess(ea.STATE),
            e.energy(),
            e.device_temperature().withAccess(ea.STATE),
            e.voltage(),
            e.current(),
            e.power_outage_memory(),
            e.led_disabled_night(),
            e.button_lock(),
            e
                .enum("button_switch_mode", exposes.access.ALL, ["relay", "relay_and_usb"])
                .withDescription("Control both relay and usb or only the relay with the physical switch button"),
            e.overload_protection(100, 2500),
        ],
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA()],
    },
    {
        zigbeeModel: ["lumi.magnet.agl02"],
        model: "MCCGQ12LM",
        vendor: "Aqara",
        description: "Door and window sensor T1",
        whiteLabel: [
            {vendor: "Aqara", model: "DW-S03D"},
            {vendor: "Yandex", model: "YNDX-00520"},
        ],
        fromZigbee: [lumi.fromZigbee.lumi_contact, lumi.fromZigbee.lumi_specific, fz.ias_contact_alarm_1],
        toZigbee: [],
        exposes: [e.contact(), e.battery(), e.battery_voltage()],
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), m.quirkCheckinInterval("1_HOUR")],
    },
    {
        zigbeeModel: ["lumi.plug.sacn02"],
        model: "QBCZ14LM",
        vendor: "Aqara",
        description: "Smart wall outlet T1",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_power, lumi.fromZigbee.lumi_specific],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            lumi.toZigbee.lumi_led_disabled_night,
            lumi.toZigbee.lumi_overload_protection,
            lumi.toZigbee.lumi_socket_button_lock,
        ],
        exposes: [
            e.switch(),
            e.power().withAccess(ea.STATE),
            e.energy(),
            e.device_temperature().withAccess(ea.STATE),
            e.voltage(),
            e.current(),
            e.power_outage_memory(),
            e.led_disabled_night(),
            e.button_lock(),
            e.overload_protection(100, 2500),
        ],
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA()],
    },
    {
        zigbeeModel: ["lumi.remote.rkba01"],
        model: "ZNXNKG02LM",
        vendor: "Aqara",
        description: "Smart rotary knob H1 (wireless)",
        version: "0.0.1",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            m.quirkCheckinInterval("1_HOUR"),
            lumiPreventReset(),
            lumiCommandMode(),
            lumiAction({actionLookup: {hold: 0, single: 1, double: 2, release: 255}}),
            lumiBattery({voltageToPercentage: {min: 2850, max: 3000}}),
            lumiKnobRotation(),
            m.enumLookup({
                name: "sensitivity",
                lookup: {low: 720, medium: 360, high: 180},
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0234, type: 0x21},
                description: "Rotation sensitivity",
                zigbeeCommandOptions: {manufacturerCode},
            }),
        ],
        configure: (device, coordinatorEndpoint) => {
            const endpoint1 = device.getEndpoint(1);
            utils.attachInputCluster(device, endpoint1, "manuSpecificLumi");
            device.save();
        },
    },
    {
        zigbeeModel: ["lumi.remote.acn003"],
        model: "WXKG16LM",
        vendor: "Aqara",
        description: "Wireless remote switch E1 (single rocker)",
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), m.quirkCheckinInterval("1_HOUR")],
        fromZigbee: [lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_specific],
        toZigbee: [lumi.toZigbee.lumi_switch_click_mode],
        exposes: [
            e.battery(),
            e.battery_voltage(),
            e.action(["single", "double", "hold"]),
            e
                .enum("click_mode", ea.ALL, ["fast", "multi"])
                .withDescription(
                    "Click mode, fast: only supports single click which will be send immediately after clicking." +
                        "multi: supports more events like double and hold",
                ),
        ],
        configure: async (device, coordinatorEndpoint) => {
            await device
                .getEndpoint(1)
                .write<"manuSpecificLumi", ManuSpecificLumi>(
                    "manuSpecificLumi",
                    {293: {value: 0x02, type: 0x20}},
                    {manufacturerCode: manufacturerCode},
                );
        },
    },
    {
        zigbeeModel: ["lumi.remote.acn004"],
        model: "WXKG17LM",
        vendor: "Aqara",
        description: "Wireless remote switch E1 (double rocker)",
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), m.quirkCheckinInterval("1_HOUR"), lumiPreventReset()],
        exposes: [
            e.battery(),
            e.battery_voltage(),
            e.action(["single_left", "single_right", "single_both", "double_left", "double_right", "hold_left", "hold_right"]),
            e
                .enum("click_mode", ea.ALL, ["fast", "multi"])
                .withDescription(
                    "Click mode, fast: only supports single click which will be send immediately after clicking, multi: supports more events like double and hold",
                ),
        ],
        fromZigbee: [lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_specific],
        toZigbee: [lumi.toZigbee.lumi_switch_click_mode],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint1 = device.getEndpoint(1);
            // set multiclick mode
            await endpoint1.write<"manuSpecificLumi", ManuSpecificLumi>(
                "manuSpecificLumi",
                {293: {value: 0x02, type: 0x20}},
                {manufacturerCode: manufacturerCode},
            );
        },
    },
    {
        zigbeeModel: ["lumi.remote.b18ac1"],
        model: "WXKG14LM",
        vendor: "Aqara",
        description: "Wireless remote switch H1 (single rocker)",
        fromZigbee: [lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_specific, fz.command_toggle],
        toZigbee: [lumi.toZigbee.lumi_switch_click_mode, lumi.toZigbee.lumi_operation_mode_opple],
        exposes: [
            e.battery(),
            e.battery_voltage(),
            e.action(["single", "double", "triple", "hold"]),
            e
                .enum("click_mode", ea.ALL, ["fast", "multi"])
                .withDescription(
                    "Click mode, fast: only supports single click which will be send immediately after clicking." +
                        "multi: supports more events like double and hold",
                ),
            e
                .enum("operation_mode", ea.ALL, ["command", "event"])
                .withDescription('Operation mode, select "command" to enable bindings (wake up the device before changing modes!)'),
        ],
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), m.quirkCheckinInterval("1_HOUR")],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint1 = device.getEndpoint(1);
            await endpoint1.write<"manuSpecificLumi", ManuSpecificLumi>(
                "manuSpecificLumi",
                {mode: 1},
                {manufacturerCode: manufacturerCode, disableResponse: true},
            );
            await endpoint1.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0125], {manufacturerCode: manufacturerCode});
        },
    },
    {
        zigbeeModel: ["lumi.airrtc.agl001"],
        model: "SRTS-A01",
        vendor: "Aqara",
        description: "Smart radiator thermostat E1",
        fromZigbee: [lumi.fromZigbee.lumi_trv, fz.thermostat, fz.battery],
        toZigbee: [lumi.toZigbee.lumi_trv, tz.thermostat_occupied_heating_setpoint],
        exposes: [
            e.setup().withDescription("Indicates if the device is in setup mode (E11)"),
            e
                .climate()
                .withSetpoint("occupied_heating_setpoint", 5, 30, 0.5)
                .withLocalTemperature(ea.STATE, "Current temperature measured by the internal or external sensor")
                .withSystemMode(["off", "heat"], ea.ALL)
                .withPreset(["manual", "away", "auto"])
                .setAccess("preset", ea.ALL),
            e.temperature_sensor_select(["internal", "external"]).withAccess(ea.ALL),
            e.external_temperature_input().withDescription("Input for remote temperature sensor (when sensor is set to external)"),
            e.calibrated().withDescription("Indicates if this valve is calibrated, use the calibrate option to calibrate"),
            e.enum("calibrate", ea.ALL, ["calibrate"]).withDescription("Calibrates the valve").withCategory("config"),
            e.child_lock().withAccess(ea.ALL),
            e.window_detection_bool(),
            e.window_open(),
            e.valve_detection_bool(),
            e
                .valve_alarm()
                .withDescription(
                    "Notifies of a temperature control abnormality if valve detection is enabled " +
                        "(e.g., thermostat not installed correctly, valve failure or incorrect calibration, " +
                        "incorrect link to external temperature sensor)",
                ),
            e.away_preset_temperature().withAccess(ea.ALL),
            e.battery_voltage(),
            e.battery(),
            e.power_outage_count(),
            e.device_temperature(),
            e.schedule(),
            e
                .schedule_settings()
                .withDescription("Smart schedule configuration (default: mon,tue,wed,thu,fri|8:00,24.0|18:00,17.0|23:00,22.0|8:00,22.0)"),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);

            // Initialize battery percentage and voltage
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x040a], {manufacturerCode: manufacturerCode});
            await endpoint.read("genPowerCfg", ["batteryVoltage"]);
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), m.quirkCheckinInterval("1_HOUR"), m.identify({isSleepy: true}), lumiZigbeeOTA()],
    },
    {
        zigbeeModel: ["aqara.feeder.acn001"],
        model: "ZNCWWSQ01LM",
        vendor: "Aqara",
        description: "Smart pet feeder C1",
        whiteLabel: [{vendor: "Aqara", model: "PETC1-M01"}],
        fromZigbee: [lumi.fromZigbee.lumi_feeder],
        toZigbee: [lumi.toZigbee.lumi_feeder],
        exposes: [
            e.enum("feed", ea.STATE_SET, ["", "START"]).withDescription("Start feeding"),
            e.enum("feeding_source", ea.STATE, ["schedule", "manual", "remote"]).withDescription("Feeding source"),
            e.numeric("feeding_size", ea.STATE).withDescription("Feeding size").withUnit("portion"),
            e.numeric("portions_per_day", ea.STATE).withDescription("Portions per day"),
            e.numeric("weight_per_day", ea.STATE).withDescription("Weight per day").withUnit("g"),
            e.binary("error", ea.STATE, true, false).withDescription("Indicates whether there is an error with the feeder"),
            e
                .list(
                    "schedule",
                    ea.STATE_SET,
                    e
                        .composite("dayTime", "dayTime", exposes.access.STATE_SET)
                        .withFeature(
                            e.enum("days", exposes.access.STATE_SET, [
                                "everyday",
                                "workdays",
                                "weekend",
                                "mon",
                                "tue",
                                "wed",
                                "thu",
                                "fri",
                                "sat",
                                "sun",
                                "mon-wed-fri-sun",
                                "tue-thu-sat",
                            ]),
                        )
                        .withFeature(e.numeric("hour", exposes.access.STATE_SET))
                        .withFeature(e.numeric("minute", exposes.access.STATE_SET))
                        .withFeature(e.numeric("size", exposes.access.STATE_SET)),
                )
                .withDescription("Feeding schedule"),
            e
                .binary("led_indicator", ea.STATE_SET, "ON", "OFF")
                .withLabel("Disable LED at night")
                .withDescription("LED indicator will be disabled every day from 21:00 to 09:00")
                .withCategory("config"),
            e.child_lock(),
            e.enum("mode", ea.STATE_SET, ["schedule", "manual"]).withDescription("Feeding mode"),
            e
                .numeric("serving_size", ea.STATE_SET)
                .withValueMin(1)
                .withValueMax(10)
                .withDescription("One serving size")
                .withUnit("portion")
                .withCategory("config"),
            e
                .numeric("portion_weight", ea.STATE_SET)
                .withValueMin(1)
                .withValueMax(20)
                .withDescription("Portion weight")
                .withUnit("g")
                .withCategory("config"),
        ],
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA(), m.forcePowerSource({powerSource: "Mains (single phase)"})],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0xfff1], {manufacturerCode: manufacturerCode});
        },
    },
    {
        zigbeeModel: ["lumi.remote.acn007"],
        model: "WXKG20LM",
        vendor: "Aqara",
        description: "Wireless mini switch E1",
        fromZigbee: [fz.battery, lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_specific],
        toZigbee: [],
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), m.quirkCheckinInterval("1_HOUR")],
        exposes: [
            e.battery(),
            e.battery_voltage(),
            e.action(["single", "double", "hold", "release"]),
            e.device_temperature(),
            e.power_outage_count(),
        ],
    },
    {
        zigbeeModel: ["lumi.remote.acn008"],
        model: "WXKG21LM",
        vendor: "Aqara",
        description: "Wireless remote switch H1M (single rocker)",
        fromZigbee: [fz.battery, lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_specific],
        toZigbee: [lumi.toZigbee.lumi_switch_click_mode],
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), m.quirkCheckinInterval("1_HOUR")],
        exposes: [
            e.battery(),
            e.battery_voltage(),
            e.action(["single", "double", "hold"]),
            e
                .enum("click_mode", ea.ALL, ["fast", "multi"])
                .withDescription(
                    "Click mode, fast: only supports single click which will be send immediately after clicking." +
                        "multi: supports more events like double and hold",
                ),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint1 = device.getEndpoint(1);
            // set "event" mode
            await endpoint1.write<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", {mode: 1}, {manufacturerCode: lumi.manufacturerCode});
            // turn on the "multiple clicks" mode, otherwise the only "single click" events.
            // if value is 1 - there will be single clicks, 2 - multiple.
            await endpoint1.write<"manuSpecificLumi", ManuSpecificLumi>(
                "manuSpecificLumi",
                {293: {value: 0x02, type: 0x20}},
                {manufacturerCode: lumi.manufacturerCode},
            );
            await reporting.bind(endpoint1, coordinatorEndpoint, ["genOnOff", "genPowerCfg"]);
        },
    },
    {
        zigbeeModel: ["lumi.remote.acn009"],
        model: "WXKG22LM",
        vendor: "Aqara",
        description: "Wireless remote switch H1M (double rocker)",
        fromZigbee: [fz.battery, lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_specific, fz.command_toggle],
        toZigbee: [lumi.toZigbee.lumi_switch_click_mode, lumi.toZigbee.lumi_operation_mode_opple],
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}, multiEndpoint: true},
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), m.quirkCheckinInterval("1_HOUR")],
        exposes: [
            e.battery(),
            e.battery_voltage(),
            e.action([
                "single_left",
                "single_right",
                "single_both",
                "double_left",
                "double_right",
                "double_both",
                "triple_left",
                "triple_right",
                "triple_both",
                "hold_left",
                "hold_right",
                "hold_both",
            ]),
            e
                .enum("click_mode", ea.ALL, ["fast", "multi"])
                .withDescription(
                    "Click mode, fast: only supports single click which will be send immediately after clicking." +
                        "multi: supports more events like double and hold",
                ),
            e
                .enum("operation_mode", ea.ALL, ["command", "event"])
                .withDescription('Operation mode, select "command" to enable bindings (wake up the device before changing modes!)'),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint1 = device.getEndpoint(1);
            const endpoint2 = device.getEndpoint(3);
            // set "event" mode
            await endpoint1.write<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", {mode: 1}, {manufacturerCode: manufacturerCode});
            // turn on the "multiple clicks" mode, otherwise the only "single click" events.
            // if value is 1 - there will be single clicks, 2 - multiple.
            await endpoint1.write<"manuSpecificLumi", ManuSpecificLumi>(
                "manuSpecificLumi",
                {293: {value: 0x02, type: 0x20}},
                {manufacturerCode: manufacturerCode},
            );
            await reporting.bind(endpoint1, coordinatorEndpoint, ["genOnOff", "genPowerCfg"]);
            await reporting.bind(endpoint2, coordinatorEndpoint, ["genOnOff"]);
            // TODO/BUG:
            // Did not understand how to separate the left and right keys in command mode -
            // the "toggleCommand" always arrives from the first endpoint
        },
    },
    {
        zigbeeModel: ["lumi.remote.b286acn03"],
        model: "WXKG04LM",
        vendor: "Aqara",
        description: "Wireless remote switch T1 (double rocker)",
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        fromZigbee: [lumi.fromZigbee.lumi_basic, lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_specific],
        toZigbee: [],
        endpoint: (device) => {
            return {left: 1, right: 2, both: 3};
        },
        exposes: [
            e.battery(),
            e.battery_voltage(),
            e.action([
                "button_1_hold",
                "button_1_release",
                "button_1_single",
                "button_1_double",
                "button_1_triple",
                "button_2_hold",
                "button_2_release",
                "button_2_single",
                "button_2_double",
                "button_2_triple",
                "button_3_hold",
                "button_3_release",
                "button_3_single",
                "button_3_double",
                "button_3_triple",
            ]),
        ],
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), m.quirkCheckinInterval("1_HOUR"), lumiZigbeeOTA()],
    },
    {
        zigbeeModel: ["lumi.switch.acn048"],
        model: "ZNQBKG38LM",
        vendor: "Aqara",
        description: "Smart wall switch Z1 (single rocker)",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiZigbeeOTA(),
            lumiPreventReset(),
            lumiOnOff({operationMode: true, powerOutageMemory: "enum", lockRelay: true}),
            lumiAction(),
            lumiElectricityMeter(),
            lumiPower(),
            lumiLedDisabledNight(),
            lumiClickMode({attribute: {ID: 0x0286, type: 0x20}}),
            lumiSetEventMode(),
        ],
    },
    {
        zigbeeModel: ["lumi.switch.acn049"],
        model: "ZNQBKG39LM",
        vendor: "Aqara",
        description: "Smart wall switch Z1 (double rocker)",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiZigbeeOTA(),
            lumiPreventReset(),
            m.deviceEndpoints({endpoints: {top: 1, bottom: 2}}),
            lumiOnOff({
                operationMode: true,
                powerOutageMemory: "enum",
                lockRelay: true,
                endpointNames: ["top", "bottom"],
            }),
            lumiAction({
                actionLookup: {hold: 0, single: 1, double: 2, release: 255},
                endpointNames: ["top", "bottom"],
            }),
            lumiElectricityMeter(),
            lumiPower(),
            lumiLedDisabledNight(),
            lumiClickMode({attribute: {ID: 0x0286, type: 0x20}}),
            lumiSetEventMode(),
        ],
    },
    {
        zigbeeModel: ["lumi.switch.acn054"],
        model: "ZNQBKG40LM",
        vendor: "Aqara",
        description: "Smart wall switch Z1 (triple rocker)",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiZigbeeOTA(),
            lumiPreventReset(),
            m.deviceEndpoints({endpoints: {top: 1, center: 2, bottom: 3}}),
            lumiOnOff({
                operationMode: true,
                powerOutageMemory: "enum",
                lockRelay: true,
                endpointNames: ["top", "center", "bottom"],
            }),
            lumiAction({
                actionLookup: {hold: 0, single: 1, double: 2, release: 255},
                endpointNames: ["top", "center", "bottom"],
            }),
            lumiElectricityMeter(),
            lumiPower(),
            lumiLedDisabledNight(),
            lumiClickMode({attribute: {ID: 0x0286, type: 0x20}}),
            lumiSetEventMode(),
        ],
    },
    {
        zigbeeModel: ["lumi.switch.acn055"],
        model: "ZNQBKG41LM",
        vendor: "Aqara",
        description: "Smart wall switch Z1 (quadruple rocker)",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiZigbeeOTA(),
            lumiPreventReset(),
            m.deviceEndpoints({endpoints: {top: 1, center: 2, bottom: 3, wireless: 4}}),
            lumiOnOff({
                operationMode: true,
                powerOutageMemory: "enum",
                lockRelay: true,
                endpointNames: ["top", "center", "bottom"],
            }),
            lumiAction({
                actionLookup: {hold: 0, single: 1, double: 2, release: 255},
                endpointNames: ["top", "center", "bottom", "wireless"],
            }),
            lumiElectricityMeter(),
            lumiPower(),
            lumiLedDisabledNight(),
            lumiClickMode({attribute: {ID: 0x0286, type: 0x20}}),
            lumiSetEventMode(),
        ],
    },
    {
        zigbeeModel: ["lumi.switch.acn056"],
        model: "ZNQBKG42LM",
        vendor: "Aqara",
        description: "Smart wall switch Z1 Pro (single rocker)",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiZigbeeOTA(),
            lumiPreventReset(),
            lumiOnOff({operationMode: true, powerOutageMemory: "enum", lockRelay: true}),
            lumiAction({extraActions: ["slider_single", "slider_double", "slider_hold", "slider_up", "slider_down"]}),
            lumiElectricityMeter(),
            lumiPower(),
            lumiLedDisabledNight(),
            lumiClickMode({attribute: {ID: 0x0286, type: 0x20}}),
            lumiSlider(),
            lumiSwitchMode(),
        ],
    },
    {
        zigbeeModel: ["lumi.switch.acn057"],
        model: "ZNQBKG43LM",
        vendor: "Aqara",
        description: "Smart wall switch Z1 Pro (double rocker)",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiZigbeeOTA(),
            lumiPreventReset(),
            m.deviceEndpoints({endpoints: {top: 1, bottom: 2}}),
            lumiOnOff({
                operationMode: true,
                powerOutageMemory: "enum",
                lockRelay: true,
                endpointNames: ["top", "bottom"],
            }),
            lumiAction({
                actionLookup: {hold: 0, single: 1, double: 2, release: 255},
                endpointNames: ["top", "bottom"],
                extraActions: ["slider_single", "slider_double", "slider_hold", "slider_up", "slider_down"],
            }),
            lumiElectricityMeter(),
            lumiPower(),
            lumiLedDisabledNight(),
            lumiClickMode({attribute: {ID: 0x0286, type: 0x20}}),
            lumiSlider(),
            lumiSwitchMode(),
        ],
    },
    {
        zigbeeModel: ["lumi.switch.acn058"],
        model: "ZNQBKG44LM",
        vendor: "Aqara",
        description: "Smart wall switch Z1 Pro (triple rocker)",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiZigbeeOTA(),
            lumiPreventReset(),
            m.deviceEndpoints({endpoints: {top: 1, center: 2, bottom: 3}}),
            lumiOnOff({
                operationMode: true,
                powerOutageMemory: "enum",
                lockRelay: true,
                endpointNames: ["top", "center", "bottom"],
            }),
            lumiAction({
                actionLookup: {hold: 0, single: 1, double: 2, release: 255},
                endpointNames: ["top", "center", "bottom"],
                extraActions: ["slider_single", "slider_double", "slider_hold", "slider_up", "slider_down"],
            }),
            lumiElectricityMeter(),
            lumiPower(),
            lumiLedDisabledNight(),
            lumiClickMode({attribute: {ID: 0x0286, type: 0x20}}),
            lumiSlider(),
            lumiSwitchMode(),
        ],
    },
    {
        zigbeeModel: ["lumi.switch.acn059"],
        model: "ZNQBKG45LM",
        vendor: "Aqara",
        description: "Smart wall switch Z1 Pro (quadruple rocker)",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiZigbeeOTA(),
            lumiPreventReset(),
            m.deviceEndpoints({endpoints: {top: 1, center: 2, bottom: 3, wireless: 4}}),
            lumiOnOff({
                operationMode: true,
                powerOutageMemory: "enum",
                lockRelay: true,
                endpointNames: ["top", "center", "bottom"],
            }),
            lumiAction({
                actionLookup: {hold: 0, single: 1, double: 2, release: 255},
                endpointNames: ["top", "center", "bottom", "wireless"],
                extraActions: ["slider_single", "slider_double", "slider_hold", "slider_up", "slider_down"],
            }),
            lumiElectricityMeter(),
            lumiPower(),
            lumiLedDisabledNight(),
            lumiClickMode({attribute: {ID: 0x0286, type: 0x20}}),
            lumiSlider(),
            lumiSwitchMode(),
        ],
    },
    {
        zigbeeModel: ["lumi.switch.acn061"],
        model: "WS-K01D",
        vendor: "Aqara",
        description: "Smart wall switch H1 20A (with neutral, single rocker)",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiZigbeeOTA(),
            lumiPreventReset(),
            lumiOnOff({operationMode: true, powerOutageMemory: "binary"}),
            lumiAction({actionLookup: {single: 1, double: 2}}),
            lumiElectricityMeter(),
            lumiPower(),
            lumiLedDisabledNight(),
            lumiSetEventMode(),
            lumiFlipIndicatorLight(),
        ],
    },
    {
        zigbeeModel: ["lumi.remote.cagl02"],
        model: "CTP-R01",
        vendor: "Aqara",
        whiteLabel: [{vendor: "Aqara", model: "MFCZQ12LM"}],
        description: "Cube T1 Pro",
        meta: {battery: {voltageToPercentage: {min: 2850, max: 3000}}},
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), m.quirkCheckinInterval("1_HOUR"), lumiZigbeeOTA()],
        fromZigbee: [
            lumi.fromZigbee.lumi_specific,
            lumi.fromZigbee.lumi_action_multistate,
            lumi.fromZigbee.lumi_action_analog,
            fz.ignore_onoff_report,
        ],
        toZigbee: [lumi.toZigbee.lumi_cube_operation_mode],
        exposes: [
            e.battery(),
            e.battery_voltage(),
            e.power_outage_count(false),
            e
                .enum("operation_mode", ea.SET, ["action_mode", "scene_mode"])
                .withDescription(
                    "[Soft Switch]: There is a configuration window, opens once an hour on itself, " +
                        "only during which the cube will respond to mode switch. " +
                        "Mode switch will be scheduled to take effect when the window becomes available. " +
                        "You can also give it a throw action (no backward motion) to force a respond! " +
                        "Otherwise, you may open lid and click LINK once to make the cube respond immediately. " +
                        "[Hard Switch]: Open lid and click LINK button 5 times.",
                ),
            e.cube_side("side"),
            e
                .action([
                    "shake",
                    "throw",
                    "tap",
                    "slide",
                    "flip180",
                    "flip90",
                    "hold",
                    "side_up",
                    "rotate_left",
                    "rotate_right",
                    "1_min_inactivity",
                    "flip_to_side",
                ])
                .withDescription("Triggered action"),
            e.cube_side("action_from_side"),
            e.angle("action_angle"),
        ],
        configure: async (device, coordinatorEndpoint) => {
            device.softwareBuildID = `0.0.0_00${device.applicationVersion}`;
            device.save();

            const endpoint = device.getEndpoint(1);
            await endpoint.write<"manuSpecificLumi", ManuSpecificLumi>(
                "manuSpecificLumi",
                {mode: 1},
                {manufacturerCode: manufacturerCode, disableDefaultResponse: true, disableResponse: true},
            );
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x148], {
                manufacturerCode: manufacturerCode,
                disableDefaultResponse: true,
                disableResponse: true,
            });
        },
    },
    {
        zigbeeModel: ["lumi.switch.acn040"],
        model: "ZNQBKG31LM",
        vendor: "Aqara",
        description: "Smart wall switch E1 (with neutral, triple rocker)",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_specific],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_switch_operation_mode_opple,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            lumi.toZigbee.lumi_switch_mode_switch,
            lumi.toZigbee.lumi_flip_indicator_light,
        ],
        endpoint: (device) => {
            return {left: 1, center: 2, right: 3};
        },
        meta: {multiEndpoint: true},
        exposes: [
            e.switch().withEndpoint("left"),
            e.switch().withEndpoint("center"),
            e.switch().withEndpoint("right"),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode for left button").withEndpoint("left"),
            e
                .enum("operation_mode", ea.ALL, ["control_relay", "decoupled"])
                .withDescription("Decoupled mode for center button")
                .withEndpoint("center"),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode for right button").withEndpoint("right"),
            e.action([
                "single_left",
                "double_left",
                "single_center",
                "double_center",
                "single_right",
                "double_right",
                "single_left_center",
                "double_left_center",
                "single_left_right",
                "double_left_right",
                "single_center_right",
                "double_center_right",
                "single_all",
                "double_all",
            ]),
            e.power_outage_memory(),
            e.device_temperature(),
            e.flip_indicator_light(),
        ],
        configure: async (device, coordinatorEndpoint) => {
            await device
                .getEndpoint(1)
                .write<"manuSpecificLumi", ManuSpecificLumi>(
                    "manuSpecificLumi",
                    {mode: 1},
                    {manufacturerCode: manufacturerCode, disableResponse: true},
                );
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA(), lumiPreventReset()],
    },
    {
        zigbeeModel: ["lumi.switch.acn029"],
        model: "ZNQBKG24LM",
        vendor: "Aqara",
        description: "Smart wall switch H1M (with neutral, single rocker)",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_power, lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_specific],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_switch_operation_mode_opple,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            lumi.toZigbee.lumi_led_disabled_night,
            lumi.toZigbee.lumi_flip_indicator_light,
        ],
        exposes: [
            e.switch(),
            e.power(),
            e.energy(),
            e.voltage(),
            e.device_temperature(),
            e.action(["single", "double"]),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode"),
            e.power_outage_memory(),
            e.led_disabled_night(),
            e.flip_indicator_light(),
        ],
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA(), lumiPreventReset()],
    },
    {
        zigbeeModel: ["lumi.switch.acn030"],
        model: "ZNQBKG25LM",
        vendor: "Aqara",
        description: "Smart wall switch H1M (with neutral, double rocker)",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_specific, lumi.fromZigbee.lumi_power],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_switch_operation_mode_opple,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            lumi.toZigbee.lumi_led_disabled_night,
            lumi.toZigbee.lumi_flip_indicator_light,
        ],
        endpoint: (device) => {
            return {left: 1, right: 2};
        },
        meta: {multiEndpoint: true, multiEndpointSkip: ["power", "energy"]},
        exposes: [
            e.power(),
            e.energy(),
            e.voltage(),
            e.switch().withEndpoint("left"),
            e.switch().withEndpoint("right"),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode for left button").withEndpoint("left"),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode for right button").withEndpoint("right"),
            e.action([
                "single_left",
                "double_left",
                "single_right",
                "double_right",
                "single_left_right",
                "double_left_right",
                "single_all",
                "double_all",
            ]),
            e.power_outage_memory(),
            e.led_disabled_night(),
            e.device_temperature(),
            e.flip_indicator_light(),
        ],
        configure: async (device, coordinatorEndpoint) => {
            await device
                .getEndpoint(1)
                .write<"manuSpecificLumi", ManuSpecificLumi>(
                    "manuSpecificLumi",
                    {mode: 1},
                    {manufacturerCode: manufacturerCode, disableResponse: true},
                );
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA(), lumiPreventReset()],
    },
    {
        zigbeeModel: ["lumi.switch.acn031"],
        model: "ZNQBKG26LM",
        vendor: "Aqara",
        description: "Smart wall switch H1M (with neutral, triple rocker)",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_specific, lumi.fromZigbee.lumi_power],
        toZigbee: [
            tz.on_off,
            lumi.toZigbee.lumi_switch_operation_mode_opple,
            lumi.toZigbee.lumi_switch_power_outage_memory,
            lumi.toZigbee.lumi_led_disabled_night,
            lumi.toZigbee.lumi_flip_indicator_light,
        ],
        endpoint: (device) => {
            return {left: 1, center: 2, right: 3};
        },
        meta: {multiEndpoint: true, multiEndpointSkip: ["power", "energy"]},
        exposes: [
            e.power(),
            e.energy(),
            e.voltage(),
            e.switch().withEndpoint("left"),
            e.switch().withEndpoint("center"),
            e.switch().withEndpoint("right"),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode for left button").withEndpoint("left"),
            e
                .enum("operation_mode", ea.ALL, ["control_relay", "decoupled"])
                .withDescription("Decoupled mode for center button")
                .withEndpoint("center"),
            e.enum("operation_mode", ea.ALL, ["control_relay", "decoupled"]).withDescription("Decoupled mode for right button").withEndpoint("right"),
            e.action([
                "single_left",
                "double_left",
                "single_center",
                "double_center",
                "single_right",
                "double_right",
                "single_left_center",
                "double_left_center",
                "single_left_right",
                "double_left_right",
                "single_center_right",
                "double_center_right",
                "single_all",
                "double_all",
            ]),
            e.power_outage_memory(),
            e.led_disabled_night(),
            e.device_temperature(),
            e.flip_indicator_light(),
        ],
        configure: async (device, coordinatorEndpoint) => {
            await device
                .getEndpoint(1)
                .write<"manuSpecificLumi", ManuSpecificLumi>(
                    "manuSpecificLumi",
                    {mode: 1},
                    {manufacturerCode: manufacturerCode, disableResponse: true},
                );
        },
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA(), lumiPreventReset()],
    },
    {
        zigbeeModel: ["lumi.plug.aeu001"],
        model: "WP-P01D",
        vendor: "Aqara",
        description: "Smart wall outlet H2 EU",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiZigbeeOTA(),
            lumiOnOff({powerOutageMemory: "enum"}),
            lumiPower(),
            lumiElectricityMeter(),
            lumiOverloadProtection(),
            lumiLedIndicator(),
            lumiButtonLock(),
            m.binary({
                name: "charging_protection",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0202, type: 0x10},
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                description: "Turn off the outlet if the power is below the set limit for half an hour",
                access: "ALL",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric({
                name: "charging_limit",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0206, type: 0x39},
                valueMin: 0.1,
                valueMax: 2,
                valueStep: 0.1,
                unit: "W",
                description: "Charging protection power limit",
                access: "ALL",
                zigbeeCommandOptions: {manufacturerCode},
            }),
        ],
    },
    {
        zigbeeModel: ["lumi.plug.aeu002"],
        model: "WP-P09D",
        vendor: "Aqara",
        description: "Wall outlet H2 UK",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            m.deviceEndpoints({endpoints: {"1": 1, "2": 2, usb: 3}}),
            m.forcePowerSource({powerSource: "Mains (single phase)"}),
            lumiZigbeeOTA(),
            // This model has no device temperature sensor.
            lumiOnOff({endpointNames: ["1", "2", "usb"], powerOutageMemory: "enum", deviceTemperature: false}),
            // The three haElectricalMeasurement endpoints do not line up with the on/off endpoints:
            // endpoint 1 measures the whole outlet, endpoint 2 socket 1 + USB combined and endpoint 3 socket 2.
            m.numeric({
                name: "power",
                cluster: "haElectricalMeasurement",
                attribute: "activePower",
                endpointNames: ["1"],
                label: "Power",
                description: "Total power consumption of the outlet",
                unit: "W",
                access: "STATE",
            }),
            m.numeric({
                name: "power",
                cluster: "haElectricalMeasurement",
                attribute: "activePower",
                endpointNames: ["2"],
                label: "Power socket 1 + USB",
                description: "Combined power consumption of socket 1 and the USB ports",
                unit: "W",
                access: "STATE",
            }),
            m.numeric({
                name: "power",
                cluster: "haElectricalMeasurement",
                attribute: "activePower",
                endpointNames: ["usb"],
                label: "Power socket 2",
                description: "Power consumption of socket 2",
                unit: "W",
                access: "STATE",
            }),
            // Voltage is not reported by this model.
            lumiElectricityMeter({voltage: false}),
            lumiMultiClick({description: "Multi-click mode for the socket 1 button", endpointName: "1"}),
            lumiMultiClick({description: "Multi-click mode for the socket 2 button", endpointName: "2"}),
            lumiAction({endpointNames: ["1", "2"], actionLookup: {hold: 0, single: 1, double: 2, release: 255}}),
            lumiChildLock({description: "Disables the socket 1 button", endpointName: "1"}),
            lumiChildLock({description: "Disables the socket 2 button", endpointName: "2"}),
            // access is STATE_SET rather than the default ALL: reading this attribute back was reported to
            // fail on this device, see https://github.com/Koenkk/zigbee-herdsman-converters/pull/11123
            lumiOverloadProtection({valueMax: 3250, access: "STATE_SET"}),
            lumiLedIndicator(),
            lumiFlipIndicatorLight(),
            m.identify(),
        ],
    },
    {
        zigbeeModel: ["lumi.plug.aeu006"],
        model: "SP-P06E",
        vendor: "Aqara",
        description: "Outdoor plug H2 EU",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiZigbeeOTA(),
            lumiOnOff({powerOutageMemory: "enum", deviceTemperature: false}),
            m.electricityMeter({cluster: "electrical", power: {divisor: 1, multiplier: 1}, voltage: false, current: false}),
            lumiElectricityMeter({voltage: false}),
            lumiOverloadProtection(),
            lumiLedIndicator(),
            lumiFlipIndicatorLight(),
            lumiChildLock(),
            m.binary({
                name: "charging_protection",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0202, type: 0x10},
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                description: "Turn off the plug if the power is below 3W for half an hour",
                access: "ALL",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.identify(),
        ],
    },
    {
        zigbeeModel: ["lumi.plug.aeu004"],
        model: "SP-P05E",
        vendor: "Aqara",
        description: "Power plug H2 EU",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiZigbeeOTA(),
            lumiOnOff({deviceTemperature: false}),
            lumiPowerOnBehavior({lookup: {on: 0, previous: 1, off: 2}}),
            m.electricityMeter({cluster: "electrical", power: {divisor: 1, multiplier: 1}, voltage: false, current: false}),
            lumiElectricityMeter({voltage: false}),
            lumiOverloadProtection(),
            lumiLedIndicator(),
            lumiFlipIndicatorLight(),
            lumiChildLock(),
            m.binary({
                name: "charging_protection",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0202, type: 0x10},
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                description: "Turn off the plug if the power is below 3W for half an hour",
                access: "ALL",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.identify(),
        ],
    },
    {
        zigbeeModel: ["lumi.plug.aeu005"],
        model: "SP-P05D",
        vendor: "Aqara",
        description: "Power plug H2 EU (RGB)",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiIndicatorLight(),
            lumiZigbeeOTA(),
            lumiOnOff({deviceTemperature: false}),
            lumiPowerOnBehavior(),
            m.electricityMeter({cluster: "electrical", power: {divisor: 1, multiplier: 1}, voltage: false, current: false}),
            lumiElectricityMeter({voltage: false}),
            lumiOverloadProtection(),
            lumiFlipIndicatorLight(),
            lumiChildLock(),
            m.binary({
                name: "charging_protection",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0202, type: 0x10},
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                description: "Turn off the plug if the power is below 3W for half an hour",
                access: "ALL",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.enumLookup({
                name: "led_color_mode",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x02df, type: 0x20},
                lookup: {fixed: 0, power: 1, daily_energy: 2, monthly_energy: 3},
                description: "Indicator light colour: fixed, or a gradient by current power, daily or monthly energy",
                access: "ALL",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric({
                name: "led_max_power",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x02e0, type: 0x39},
                valueMin: 0,
                valueMax: 3840,
                unit: "W",
                description: "Power at the top of the indicator colour gradient",
                access: "ALL",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric({
                name: "led_max_energy",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x02e1, type: 0x39},
                valueMin: 0,
                valueMax: 10000,
                unit: "kWh",
                description: "Daily or monthly energy at the top of the indicator colour gradient",
                access: "ALL",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.identify(),
        ],
    },
    {
        zigbeeModel: ["lumi.plug.aeu007"],
        model: "SP-P06D",
        vendor: "Aqara",
        description: "Outdoor power plug H2 EU (RGB)",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiIndicatorLight(),
            lumiZigbeeOTA(),
            lumiOnOff({deviceTemperature: false}),
            lumiPowerOnBehavior(),
            m.electricityMeter({cluster: "electrical", power: {divisor: 1, multiplier: 1}, voltage: false, current: false}),
            lumiElectricityMeter({voltage: false}),
            lumiOverloadProtection(),
            lumiFlipIndicatorLight(),
            lumiChildLock(),
            m.binary({
                name: "charging_protection",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0202, type: 0x10},
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                description: "Turn off the plug if the power is below 3W for half an hour",
                access: "ALL",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.enumLookup({
                name: "led_color_mode",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x02df, type: 0x20},
                lookup: {fixed: 0, power: 1, daily_energy: 2, monthly_energy: 3},
                description: "Indicator light colour: fixed, or a gradient by current power, daily or monthly energy",
                access: "ALL",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric({
                name: "led_max_power",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x02e0, type: 0x39},
                valueMin: 0,
                valueMax: 3840,
                unit: "W",
                description: "Power at the top of the indicator colour gradient",
                access: "ALL",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric({
                name: "led_max_energy",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x02e1, type: 0x39},
                valueMin: 0,
                valueMax: 10000,
                unit: "kWh",
                description: "Daily or monthly energy at the top of the indicator colour gradient",
                access: "ALL",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.identify(),
        ],
    },
    {
        zigbeeModel: ["lumi.light.acn032", "lumi.light.acn031"],
        model: "CL-L02D",
        vendor: "Aqara",
        description: "Ceiling light T1M",
        whiteLabel: [
            {
                model: "HCXDD12LM",
                vendor: "Aqara",
                description: "Ceiling light T1",
                fingerprint: [{modelID: "lumi.light.acn031"}],
            },
        ],

        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0515], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0516], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x051f], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0520], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0522], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0523], {manufacturerCode: manufacturerCode});
            await endpoint.read("genLevelCtrl", [0x0012], {});
            await endpoint.read("genLevelCtrl", [0x0013], {});
        },

        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            m.deviceEndpoints({endpoints: {white: 1, rgb: 2}}),
            lumiLight({colorTemp: true, endpointNames: ["white"]}),
            lumiLight({
                colorTemp: true,
                deviceTemperature: false,
                powerOutageCount: false,
                color: {modes: ["xy"]},
                endpointNames: ["rgb"],
            }),
            m.forcePowerSource({powerSource: "Mains (single phase)"}),
            lumiPowerOnBehavior({lookup: {on: 0, previous: 1, off: 2}}),
            m.identify(),
            lumiZigbeeOTA(),
            lumi.lumiModernExtend.lumiDimmingRangeMin(),
            lumi.lumiModernExtend.lumiDimmingRangeMax(),
            lumi.lumiModernExtend.lumiOnOffDuration(),
            lumi.lumiModernExtend.lumiOffOnDuration(),
            lumi.lumiModernExtend.lumiT1MEffect(),
            lumi.lumiModernExtend.lumiRGBEffectSpeed(),
            lumi.lumiModernExtend.lumiRGBEffectColors(),
            lumi.lumiModernExtend.lumiSegmentColors(),
        ],
    },
    {
        zigbeeModel: ["lumi.switch.rkna01"],
        model: "ZNXNKG01LM",
        vendor: "Aqara",
        description: "Smart rotary knob H1 (with neutral)",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiPreventReset(),
            m.deviceEndpoints({endpoints: {left: 1, center: 2, right: 3}}),
            lumiOnOff({powerOutageMemory: "binary", endpointNames: ["left", "center", "right"]}),
            lumiCommandMode(),
            lumiAction({actionLookup: {hold: 0, single: 1, double: 2, release: 255}}),
            lumiKnobRotation(),
            lumiElectricityMeter(),
            lumiPower({reporting: false}),
            lumiZigbeeOTA(),
        ],
    },
    {
        zigbeeModel: ["lumi.valve.agl001"],
        model: "VC-X01D",
        vendor: "Aqara",
        description: "Valve controller T1",
        extend: [lumiZigbeeOTA(), m.onOff({powerOnBehavior: false}), m.battery({dontDividePercentage: true})],
    },
    {
        zigbeeModel: ["lumi.switch.agl009"],
        model: "WS-K07E",
        vendor: "Aqara",
        description: "Light switch H2 EU (single rocker)",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiZigbeeOTA(),
            lumiPreventLeave(),
            m.deviceEndpoints({endpoints: {up: 1, down: 4}}),
            m.bindCluster({endpointNames: ["up", "down"], cluster: "manuSpecificLumi", clusterType: "input"}),
            m.bindCluster({endpointNames: ["up"], cluster: "genOnOff", clusterType: "input"}),
            // Configuring reporting for current fails
            // https://github.com/Koenkk/zigbee2mqtt/issues/27525
            m.electricityMeter({voltage: false, current: {divisor: 1, multiplier: 1}, configureReporting: false}),
            lumiLedIndicator(),
            lumiFlipIndicatorLight(),
            lumiAction({endpointNames: ["up", "down"], actionLookup: {hold: 0, single: 1, double: 2, release: 255}}),
            lumiOnOff({powerOutageMemory: "enum", endpointNames: ["up"]}),
            lumiOperationMode({description: "Decoupled mode for switch", endpointName: "up"}),
            lumiLockRelay({description: "Lock switch", endpointName: "up"}),
            lumiMultiClick({description: "Multi-click mode for down button", endpointName: "down"}),
        ],
    },
    {
        zigbeeModel: ["lumi.light.agl001", "lumi.light.agl003", "lumi.light.agl005", "lumi.light.agl007"],
        model: "T2_E27",
        vendor: "Aqara",
        description: "E27 RGB led bulb",
        whiteLabel: [
            {
                model: "T2_GU10",
                vendor: "Aqara",
                description: "GU10 RGB led bulb",
                fingerprint: [{modelID: "lumi.light.agl005"}, {modelID: "lumi.light.agl007"}],
            },
            {
                model: "T2_E26",
                vendor: "Aqara",
                description: "E26 RGB led bulb",
                fingerprint: [{modelID: "lumi.light.agl001"}],
            },
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0515], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0516], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x051f], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0520], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0523], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0528], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x052c], {manufacturerCode: manufacturerCode});
            await endpoint.read("genLevelCtrl", [0x0012], {});
            await endpoint.read("genLevelCtrl", [0x0013], {});
        },
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiLight({colorTemp: true, color: true, colorTempRange: [111, 500]}),
            lumiPowerOnBehavior({lookup: {off: 0, on: 1, reverse: 2, restore: 3}}),
            m.identify(),
            m.forcePowerSource({powerSource: "Mains (single phase)"}),
            lumiZigbeeOTA(),
            lumi.lumiModernExtend.lumiDimmingRangeMin(),
            lumi.lumiModernExtend.lumiDimmingRangeMax(),
            lumi.lumiModernExtend.lumiOffOnDuration(),
            lumi.lumiModernExtend.lumiOnOffDuration(),
            lumi.lumiModernExtend.lumiTransitionCurveCurvature(),
            lumi.lumiModernExtend.lumiTransitionInitialBrightness(),
            lumi.lumiModernExtend.lumiRGBEffect({off: 0, breathing: 1, candlelight: 2, fading: 3, flash: 4}),
            lumi.lumiModernExtend.lumiRGBEffectSpeed(),
            lumi.lumiModernExtend.lumiRGBEffectColors(),
        ],
    },
    {
        zigbeeModel: ["lumi.light.agl002", "lumi.light.agl004", "lumi.light.agl006", "lumi.light.agl008"],
        model: "T2_E27_CCT",
        vendor: "Aqara",
        description: "E27 CCT led bulb",
        whiteLabel: [
            {
                model: "T2_GU10_CCT",
                vendor: "Aqara",
                description: "GU10 CCT led bulb",
                fingerprint: [{modelID: "lumi.light.agl006"}, {modelID: "lumi.light.agl008"}],
            },
            {
                model: "T2_E26_CCT",
                vendor: "Aqara",
                description: "E26 CCT led bulb",
                fingerprint: [{modelID: "lumi.light.agl002"}],
            },
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0515], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0516], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0528], {manufacturerCode: manufacturerCode});
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x052c], {manufacturerCode: manufacturerCode});
            await endpoint.read("genLevelCtrl", [0x0012], {});
            await endpoint.read("genLevelCtrl", [0x0013], {});
        },
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiLight({colorTemp: true, colorTempRange: [153, 370]}),
            lumiPowerOnBehavior({lookup: {off: 0, on: 1, reverse: 2, restore: 3}}),
            m.identify(),
            m.forcePowerSource({powerSource: "Mains (single phase)"}),
            lumiZigbeeOTA(),
            lumi.lumiModernExtend.lumiDimmingRangeMin(),
            lumi.lumiModernExtend.lumiDimmingRangeMax(),
            lumi.lumiModernExtend.lumiOffOnDuration(),
            lumi.lumiModernExtend.lumiOnOffDuration(),
            lumi.lumiModernExtend.lumiTransitionCurveCurvature(),
            lumi.lumiModernExtend.lumiTransitionInitialBrightness(),
        ],
    },
    {
        zigbeeModel: ["lumi.switch.agl010"],
        whiteLabel: [{model: "WS-K08D", vendor: "Aqara"}],
        model: "WS-K08E",
        vendor: "Aqara",
        description: "Light switch H2 EU (double rocker)",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiZigbeeOTA(),
            lumiPreventLeave(),
            m.deviceEndpoints({endpoints: {left: 1, right: 2, left_down: 4, right_down: 5}}),
            m.bindCluster({endpointNames: ["left", "left_down", "right", "right_down"], cluster: "manuSpecificLumi", clusterType: "input"}),
            m.bindCluster({endpointNames: ["left", "right"], cluster: "genOnOff", clusterType: "input"}),
            // Configuring reporting for current fails
            // https://github.com/Koenkk/zigbee2mqtt/issues/27525
            m.electricityMeter({voltage: false, current: {divisor: 1, multiplier: 1}, configureReporting: false}),
            lumiLedIndicator(),
            lumiFlipIndicatorLight(),
            lumiAction({endpointNames: ["left", "right"], actionLookup: {single: 1}}),
            lumiAction({endpointNames: ["left_down", "right_down"], actionLookup: {hold: 0, single: 1, double: 2, release: 255}}),
            lumiOnOff({powerOutageMemory: "enum", endpointNames: ["left", "right"]}),
            lumiOperationMode({description: "Decoupled mode for left switch", endpointName: "left"}),
            lumiOperationMode({description: "Decoupled mode for right switch", endpointName: "right"}),
            lumiLockRelay({description: "Lock left switch", endpointName: "left"}),
            lumiLockRelay({description: "Lock right switch", endpointName: "right"}),
            lumiMultiClick({description: "Multi-click mode for left down button", endpointName: "left_down"}),
            lumiMultiClick({description: "Multi-click mode for right down button", endpointName: "right_down"}),
            m.identify(),
        ],
    },
    {
        zigbeeModel: ["lumi.switch.aeu003"],
        model: "DS-K02D/DS-K02E",
        vendor: "Aqara",
        description: "Aqara Shutter Switch H2 EU",
        meta: {
            overrideHaDiscoveryPayload: (payload) => {
                if (payload.position_topic && payload.set_position_topic) {
                    payload.device_class = "shutter";
                }
            },
        },
        version: "0.0.2",
        configure: configureAqaraH2EuShutterSwitch,
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiAqaraH2EuShutterSwitchAction(),
            lumiZigbeeOTA(),
            m.deviceEndpoints({
                endpoints: aqaraH2EuShutterSwitchEndpoints,
                multiEndpointSkip: aqaraH2EuShutterSwitchMultiEndpointSkip,
            }),
            m.electricityMeter({cluster: "metering", power: false, energy: {divisor: 1000}}),
            m.windowCovering({controls: ["lift"], coverInverted: true, configureReporting: true}),
            lumiMultiClick({description: "Multi-click mode for top wireless button", endpointName: "top_wireless_button"}),
            lumiMultiClick({description: "Multi-click mode for bottom wireless button", endpointName: "bottom_wireless_button"}),
        ],
    },
    {
        zigbeeModel: ["lumi.switch.agl011"],
        model: "KD-R01D",
        vendor: "Aqara",
        description: "Dimmer switch H2 EU",
        exposes: [e.device_temperature()],
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiZigbeeOTA(),
            lumiPreventLeave(),
            m.bindCluster({cluster: "genOnOff", clusterType: "input"}),
            m.bindCluster({cluster: "genLevelCtrl", clusterType: "input"}),
            lumiPower(),
            lumiElectricityMeter(),
            lumiLedIndicator(),
            lumiFlipIndicatorLight(),
            lumiPowerOnBehavior(),
            // Before m.light(): its toZigbee converter adds the fade-in to `state`/`brightness` commands
            lumiDimmerOnLevel(),
            m.light({
                powerOnBehavior: false,
                levelConfig: {
                    features: ["execute_if_off", "on_transition_time", "off_transition_time"],
                },
            }),
            lumiKnobRotation({withButtonState: true, pressedEndpoint: 72, withPressTurnWhileOff: true}),
            lumiOperationMode({description: "Decoupled mode for knob"}),
            lumiAction({actionLookup: {hold: 0, single: 1, double: 2, release: 255}}),
            lumiMultiClick(),
            lumiSwitchMode(),
            m.enumLookup<"manuSpecificLumi", ManuSpecificLumi>({
                name: "event_mode",
                lookup: {command: 0, event: 1},
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0009, type: 0x20},
                description: "Aqara command/event mode",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.enumLookup<"manuSpecificLumi", ManuSpecificLumi>({
                name: "sensitivity",
                lookup: {low: 720, medium: 360, high: 180},
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0234, type: 0x21},
                description: "Rotation sensitivity",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.enumLookup<"manuSpecificLumi", ManuSpecificLumi>({
                name: "phase",
                lookup: {forward: 0, reverse: 1},
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x030a, type: 0x20},
                description: "Dimming phase",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "min_brightness",
                valueMin: 0,
                valueMax: 99,
                unit: "%",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0515, type: 0x20},
                description: "Minimum brightness level",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "max_brightness",
                valueMin: 1,
                valueMax: 100,
                unit: "%",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0516, type: 0x20},
                description: "Maximum brightness level",
                zigbeeCommandOptions: {manufacturerCode},
            }),
        ],
    },
    {
        zigbeeModel: ["lumi.switch.agl007"],
        model: "WS-K05E",
        vendor: "Aqara",
        description: "Dimmer Switch H2 US",
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiLight({
                effect: false,
                powerOnBehavior: false,
                powerOutageCount: true,
                deviceTemperature: true,
                configureReporting: true,
                levelConfig: {
                    features: ["execute_if_off", "on_transition_time", "off_transition_time", "on_level"],
                },
            }),
            m.deviceEndpoints({
                endpoints: {power: 1, bright: 2, dim: 3, 21: 21, 71: 71, 72: 72},
            }),
            lumiZigbeeOTA(),
            lumiPreventLeave(),
            lumiPreventReset(),
            m.bindCluster({cluster: "genOnOff", clusterType: "input"}),
            m.bindCluster({cluster: "genLevelCtrl", clusterType: "input"}),
            m.bindCluster({cluster: "manuSpecificLumi", clusterType: "input"}),
            lumiPower(),
            lumiElectricityMeter(),
            lumiLedIndicator(),
            lumiFlipIndicatorLight(),
            lumiSwitchMode(),
            lumiSetEventMode(),
            lumiOperationMode({
                description: "Decoupled mode for the load relay (decoupling power disables bright/dim buttons)",
                endpointName: "power",
            }),
            lumiOperationMode({
                description: "Decoupled mode for the brightness up button (disabled when power is decoupled)",
                endpointName: "bright",
            }),
            lumiOperationMode({
                description: "Decoupled mode for the brightness down button (disabled when power is decoupled)",
                endpointName: "dim",
            }),
            lumiPowerOnBehavior(),
            lumiAction({
                actionLookup: {hold: 0, single: 1, double: 2, release: 255},
                endpointNames: ["power", "bright", "dim"],
            }),
            lumiMultiClick({
                description: "Multi-click mode for power button",
                endpointName: "power",
            }),
            lumiMultiClick({
                description: "Multi-click mode for brightness up button",
                endpointName: "bright",
            }),
            lumiMultiClick({
                description: "Multi-click mode for brightness down button",
                endpointName: "dim",
            }),
            m.enumLookup<"manuSpecificLumi", ManuSpecificLumi>({
                name: "phase",
                lookup: {forward: 0, reverse: 1},
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x030a, type: 0x20},
                description: "Dimming phase",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "min_brightness",
                valueMin: 0,
                valueMax: 99,
                unit: "%",
                access: "STATE_SET",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0515, type: 0x20},
                description: "Minimum brightness level",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "max_brightness",
                valueMin: 1,
                valueMax: 100,
                unit: "%",
                access: "STATE_SET",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0516, type: 0x20},
                description: "Maximum brightness level",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
        ],
        meta: {
            multiEndpoint: true,
            multiEndpointSkip: ["state", "brightness", "level_config"],
        },
    },
    {
        zigbeeModel: ["lumi.switch.agl006"],
        model: "WS-K04E",
        vendor: "Aqara",
        description: "Light Switch H2 US (quadruple rocker)",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_specific],
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiZigbeeOTA(),
            lumiPreventReset(),
            m.deviceEndpoints({endpoints: {top: 1, center: 2, bottom: 3, wireless: 4}}),
            m.bindCluster({endpointNames: ["top", "center", "bottom", "wireless"], cluster: "manuSpecificLumi", clusterType: "input"}),
            m.bindCluster({endpointNames: ["top", "center", "bottom"], cluster: "genOnOff", clusterType: "input"}),
            lumiPower(),
            lumiOnOff({
                operationMode: true,
                powerOutageMemory: "enum",
                lockRelay: true,
                endpointNames: ["top", "center", "bottom"],
            }),
            lumiAction({
                actionLookup: {hold: 0, single: 1, double: 2, release: 255},
                endpointNames: ["top", "center", "bottom", "wireless"],
            }),
            lumiMultiClick({description: "Multi-click mode for wireless button", endpointName: "wireless"}),
            lumiLedDisabledNight(),
            lumiFlipIndicatorLight(),
            lumiSwitchMode(),
        ],
    },
    {
        zigbeeModel: ["lumi.switch.agl004"],
        model: "WS-K02E",
        vendor: "Aqara",
        description: "Light Switch H2 US (double rocker)",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_specific],
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiZigbeeOTA(),
            lumiPreventReset(),
            m.deviceEndpoints({endpoints: {top: 1, wireless: 4}}),
            m.bindCluster({endpointNames: ["top", "wireless"], cluster: "manuSpecificLumi", clusterType: "input"}),
            m.bindCluster({endpointNames: ["top"], cluster: "genOnOff", clusterType: "input"}),
            lumiPower(),
            lumiOnOff({
                operationMode: true,
                powerOutageMemory: "enum",
                lockRelay: true,
                endpointNames: ["top"],
            }),
            lumiAction({
                actionLookup: {hold: 0, single: 1, double: 2, release: 255},
                endpointNames: ["top", "wireless"],
            }),
            lumiMultiClick({description: "Multi-click mode for wireless button", endpointName: "wireless"}),
            lumiLedDisabledNight(),
            lumiFlipIndicatorLight(),
            lumiSwitchMode(),
        ],
    },
    {
        zigbeeModel: ["lumi.sensor_ht.agl001"],
        model: "TH-S04D",
        vendor: "Aqara",
        description: "Climate Sensor W100",
        fromZigbee: [lumi.fromZigbee.lumi_specific, lumi.fromZigbee.w100_specific, lumi.fromZigbee.w100_temperature],
        toZigbee: [lumi.toZigbee.w100_pmtsd, lumi.toZigbee.w100_mode],
        exposes: [
            e
                .binary("thermostat_mode", ea.ALL, "ON", "OFF")
                .withDescription(
                    "ON: Enables thermostat mode, buttons send encrypted payloads, and the middle line is displayed. OFF: Disables thermostat mode, buttons send actions, and the middle line is hidden.",
                ),
            e.action(["W100_PMTSD_request"]).withDescription("PMTSD request sent by the W100 via the 08000844 sequence"),
            e.battery(),
        ],
        options: [
            e
                .numeric("min_target_temp", ea.STATE_SET)
                .withValueMin(-20)
                .withValueMax(60)
                .withValueStep(0.5)
                .withUnit("°C")
                .withCategory("config")
                .withDescription("Minimum target temperature for the thermostat (default: 5°C)"),
            e
                .numeric("max_target_temp", ea.STATE_SET)
                .withValueMin(-20)
                .withValueMax(60)
                .withValueStep(0.5)
                .withUnit("°C")
                .withCategory("config")
                .withDescription("Maximum target temperature for the thermostat (default: 30°C)"),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);

            if (!device.meta) device.meta = {};
            // biome-ignore lint/suspicious/noExplicitAny: ignored using `--suppress`
            if (!device.meta.state) (device.meta as any).state = {};

            // Send thermostat_mode = OFF on a new device, it also detects the protocol. Not when the user enabled it: Z2M also
            // runs configure after an OTA update, the subscription is then restored after the reboot (0x00EE).
            if (device.meta.w100ThermostatMode !== "ON") {
                // We construct a fake meta object as convertSet needs it.
                // biome-ignore lint/suspicious/noExplicitAny: ignored using `--suppress`
                const meta = {device, state: (device.meta as any).state, logger} as any;
                try {
                    // biome-ignore lint/suspicious/noExplicitAny: ignored using `--suppress`
                    await lumi.toZigbee.w100_mode.convertSet(endpoint, "thermostat_mode", "OFF", meta as any);
                } catch (_error) {
                    // ignore
                }
            }

            // 0x0174 and 0x00F7 are only reported when bound.
            await reporting.bind(endpoint, coordinatorEndpoint, ["manuSpecificLumi"]);
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0172], {manufacturerCode});

            logger.info("Aqara W100: configure completed", NS);
        },
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumi.modernExtend.w100Thermostat(),
            lumiZigbeeOTA(),
            // The W100 reports based on its own settings (e.g. temp_threshold), don't filter these.
            m.temperature({reporting: {min: 1, max: 3600, change: 1}}),
            m.humidity({reporting: {min: 1, max: 3600, change: 1}}),
            lumiExternalSensor(),
            m.deviceEndpoints({endpoints: {plus: 1, center: 2, minus: 3}}),
            lumiAction({
                actionLookup: {hold: 0, single: 1, double: 2, release: 255},
                endpointNames: ["plus", "center", "minus"],
            }),
            m.binary<"manuSpecificLumi", ManuSpecificLumi>({
                name: "auto_hide_middle_line",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0173, type: Zcl.DataType.BOOLEAN},
                valueOn: [true, 0],
                valueOff: [false, 1],
                description:
                    "Applies only when thermostat mode is enabled. True: Hides the middle line after 30 seconds of inactivity. False: Always displays the middle line.",
                access: "ALL",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
                reporting: false,
            }),
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "high_temperature",
                valueMin: 26,
                valueMax: 60,
                valueStep: 0.5,
                scale: 100,
                unit: "°C",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0167, type: Zcl.DataType.INT16},
                description: "High temperature alert",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "low_temperature",
                valueMin: -20,
                valueMax: 20,
                valueStep: 0.5,
                scale: 100,
                unit: "°C",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0166, type: Zcl.DataType.INT16},
                description: "Low temperature alert",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "high_humidity",
                valueMin: 65,
                valueMax: 100,
                valueStep: 1,
                scale: 100,
                unit: "%",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x016e, type: Zcl.DataType.INT16},
                description: "High humidity alert",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "low_humidity",
                valueMin: 0,
                valueMax: 30,
                valueStep: 1,
                scale: 100,
                unit: "%",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x016d, type: Zcl.DataType.INT16},
                description: "Low humidity alert",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.enumLookup<"manuSpecificLumi", ManuSpecificLumi>({
                name: "sampling",
                lookup: {low: 1, standard: 2, high: 3, custom: 4},
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0170, type: Zcl.DataType.UINT8},
                description: "Temperature and Humidity sampling settings",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "period",
                valueMin: 0.5,
                valueMax: 600,
                valueStep: 0.5,
                scale: 1000,
                unit: "sec",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0162, type: Zcl.DataType.UINT32},
                description: "Sampling period",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.enumLookup<"manuSpecificLumi", ManuSpecificLumi>({
                name: "temp_report_mode",
                lookup: {no: 0, threshold: 1, period: 2, threshold_period: 3},
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0165, type: Zcl.DataType.UINT8},
                description: "Temperature reporting mode",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "temp_period",
                valueMin: 1,
                valueMax: 600,
                valueStep: 1,
                scale: 1000,
                unit: "sec",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0163, type: Zcl.DataType.UINT32},
                description: "Temperature reporting period",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "temp_threshold",
                valueMin: 0.2,
                valueMax: 3,
                valueStep: 0.1,
                scale: 100,
                unit: "°C",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0164, type: Zcl.DataType.UINT16},
                description: "Temperature reporting threshold",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.enumLookup<"manuSpecificLumi", ManuSpecificLumi>({
                name: "humi_report_mode",
                lookup: {no: 0, threshold: 1, period: 2, threshold_period: 3},
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x016c, type: Zcl.DataType.UINT8},
                description: "Humidity reporting mode",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "humi_period",
                valueMin: 1,
                valueMax: 600,
                valueStep: 1,
                scale: 1000,
                unit: "sec",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x016a, type: Zcl.DataType.UINT32},
                description: "Humidity reporting period",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "humi_threshold",
                valueMin: 2,
                valueMax: 10,
                valueStep: 0.5,
                scale: 100,
                unit: "%",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x016b, type: Zcl.DataType.UINT16},
                description: "Humidity reporting threshold",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.identify(),
        ],
    },
    {
        zigbeeModel: ["lumi.switch.agl005"],
        model: "WS-K03E",
        vendor: "Aqara",
        description: "Light Switch H2 US (2 Buttons, 2 Channels)",
        fromZigbee: [fz.on_off, lumi.fromZigbee.lumi_action_multistate, lumi.fromZigbee.lumi_specific],
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumiZigbeeOTA(),
            lumiPreventReset(),
            m.deviceEndpoints({endpoints: {up: 1, down: 2}}),
            m.bindCluster({endpointNames: ["up", "down"], cluster: "manuSpecificLumi", clusterType: "input"}),
            m.bindCluster({endpointNames: ["up", "down"], cluster: "genOnOff", clusterType: "input"}),
            lumiPower(),
            lumiOnOff({
                operationMode: true,
                powerOutageMemory: "enum",
                lockRelay: true,
                endpointNames: ["up", "down"],
            }),
            lumiAction({
                actionLookup: {hold: 0, single: 1, double: 2, release: 255},
                endpointNames: ["up", "down"],
            }),
            lumiLedDisabledNight(),
            lumiFlipIndicatorLight(),
            lumiSwitchMode(),
        ],
    },
    {
        zigbeeModel: ["lumi.light.acn006"],
        model: "H1-EU",
        vendor: "Aqara",
        description: "Pro track light",
        extend: [m.light({colorTemp: {range: [166, 370]}})],
    },
    {
        zigbeeModel: ["lumi.airrtc.aeu005"],
        model: "WT-A03E",
        vendor: "Aqara",
        description: "Radiator thermostat W600",
        meta: {
            overrideHaDiscoveryPayload: (payload) => {
                if (payload.mode_command_topic?.endsWith("/system_mode")) {
                    payload.mode_state_template =
                        "{% if value_json is defined and value_json.system_mode is defined and value_json.system_mode in ['off', 'heat', 'auto'] %}" +
                        "{{ value_json.system_mode }}" +
                        "{% else %}off{% endif %}";
                    payload.preset_mode_value_template =
                        "{% if value_json is defined and value_json.preset is defined and value_json.preset in ['home', 'away', 'sleep', 'vacation', 'wind_down'] %}" +
                        "{{ value_json.preset }}" +
                        "{% else %}none{% endif %}";
                    payload.temperature_state_template =
                        "{% if value_json is defined and value_json.occupied_heating_setpoint is defined and value_json.occupied_heating_setpoint is not none %}" +
                        "{{ value_json.occupied_heating_setpoint }}" +
                        "{% else %}None{% endif %}";
                    payload.current_temperature_template =
                        "{% if value_json is defined and value_json.local_temperature is defined and value_json.local_temperature is not none %}" +
                        "{{ value_json.local_temperature }}" +
                        "{% else %}None{% endif %}";
                }

                if (typeof payload.value_template === "string" && payload.value_template.includes("value_json.override_active")) {
                    payload.icon = "mdi:cursor-pointer";
                }

                if (typeof payload.value_template === "string" && payload.value_template.includes("value_json.schedule_upload_status")) {
                    payload.icon = "mdi:upload-multiple";
                }

                if (typeof payload.value_template === "string" && payload.value_template.includes("value_json.calibrated")) {
                    payload.icon = "mdi:tune";
                }
            },
        },
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            m.customTimeResponse("2000_LOCAL"),
            w600Heartbeat(),
            w600Thermostat(),
            w600ExternalTempSensor(),
            m.enumLookup<"manuSpecificLumi", ManuSpecificLumi>({
                name: "calibrate",
                lookup: {start: 1},
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0270, type: Zcl.DataType.UINT8},
                description: "Start valve calibration",
                access: "SET",
                label: "Calibrate",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.enumLookup<"manuSpecificLumi", ManuSpecificLumi>({
                name: "calibrated",
                lookup: {not_ready: 0, ready: 1, error: 2, in_progress: 3},
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x027b, type: Zcl.DataType.UINT8},
                description: "Valve calibration state",
                access: "STATE_GET",
                label: "Calibration status",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.binary<"manuSpecificLumi", ManuSpecificLumi>({
                name: "temperature_control_abnormal_notification",
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0274, type: 0x20},
                description:
                    "Enable or disable reporting of abnormal temperature control status. When enabled, the valve alarm is set to true if an abnormality is detected",
                access: "ALL",
                label: "Temperature control abnormal notification",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.binary<"manuSpecificLumi", ManuSpecificLumi>({
                name: "display_flip",
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0330, type: 0x20},
                description: "Flip the display orientation",
                access: "ALL",
                label: "Display flip",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            w600Schedule(),
            m.binary<"manuSpecificLumi", ManuSpecificLumi>({
                name: "window_detection",
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0273, type: 0x20},
                description: "Enable or disable open window detection. When enabled, the window_open is set to true if an open window is detected",
                access: "ALL",
                label: "Open window detection",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.binary<"manuSpecificLumi", ManuSpecificLumi>({
                name: "child_lock",
                valueOn: ["LOCK", 1],
                valueOff: ["UNLOCK", 0],
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0277, type: 0x20},
                description: "Lock or unlock the physical controls on the device",
                access: "ALL",
                label: "Child lock",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "anti_freeze_temperature",
                valueMin: 5,
                valueMax: 15,
                valueStep: 0.5,
                scale: 100,
                unit: "°C",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0279, type: Zcl.DataType.UINT32},
                description:
                    "Minimum temperature limit for frost protection. Turns the thermostat on regardless of setpoint if the temperature drops below this.",
                entityCategory: "config",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            w600PresetTemperatureTable(),
            w600WeeklySchedule(),
            w600ValvePosition(),
            m.identify(),
            lumiZigbeeOTA(),
        ],
    },
    {
        zigbeeModel: ["lumi.airrtc.aeu001"],
        model: "UT-A01E",
        vendor: "Aqara",
        description: "Floor heating thermostat W500",
        ota: true,
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            m.electricityMeter({current: false, voltage: false, power: {divisor: 1}, energy: {divisor: 1000}}),
            m.thermostat({
                setpoints: {values: {occupiedHeatingSetpoint: {min: 5, max: 40, step: 0.5}}, configure: {skip: true}},
                localTemperatureCalibration: {values: true},
                temperatureSetpointHold: {configure: {skip: true}},
                temperatureSetpointHoldDuration: true,
                systemMode: {values: ["off", "heat"]},
                runningState: {
                    values: ["idle", "heat", "cool", "fan_only"],
                },
                setpointsLimit: {
                    maxHeatSetpointLimit: {min: 5, max: 30, step: 0.5},
                    minHeatSetpointLimit: {min: 5, max: 30, step: 0.5},
                },
            }),
            m.enumLookup<"manuSpecificLumi", ManuSpecificLumi>({
                name: "preset",
                lookup: {home: 1, away: 2, sleep: 3, vacation: 5, evening: 6, manual: 8},
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0311, type: Zcl.DataType.UINT8},
                description: "Preset",
                access: "ALL",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.enumLookup<"manuSpecificLumi", ManuSpecificLumi>({
                name: "state",
                lookup: {working: 0, idle: 2},
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0310, type: Zcl.DataType.UINT8},
                description: "State",
                access: "STATE_GET",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.humidity({reporting: false}),
            m.enumLookup<"manuSpecificLumi", ManuSpecificLumi>({
                name: "sensor",
                lookup: {internal: 0, external: 1, ntc: 2},
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0280, type: Zcl.DataType.UINT8},
                description: "Temperature sensor source",
                access: "ALL",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            lumi.lumiModernExtend.w500NtcSensor(),
            m.binary<"manuSpecificLumi", ManuSpecificLumi>({
                name: "window_detection",
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0273, type: 0x20},
                description: "Enables/disables window detection on the device",
                access: "ALL",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            lumi.lumiModernExtend.lumiPowerOutageMemory(),
            m.binary<"manuSpecificLumi", ManuSpecificLumi>({
                name: "child_lock",
                valueOn: ["LOCK", 1],
                valueOff: ["UNLOCK", 0],
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0277, type: 0x20},
                description: "Enables/disables physical input on the device",
                access: "ALL",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "hysteresis",
                valueMin: 0,
                valueMax: 3,
                valueStep: 0.5,
                scale: 10,
                unit: "°C",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x030c, type: Zcl.DataType.UINT8},
                description: "Hysteresis",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.identify(),
        ],
    },
    {
        zigbeeModel: ["lumi.sensor_occupy.agl8"],
        model: "PS-S04D",
        vendor: "Aqara",
        description: "Presence sensor FP300",
        fromZigbee: [lumi.fromZigbee.lumi_specific],
        toZigbee: [lumi.toZigbee.lumi_presence, lumi.toZigbee.lumi_motion_sensitivity],
        exposes: [e.power_outage_count(), e.motion_sensitivity_select(["low", "medium", "high"]).withDescription("Presence Detection Sensitivity.")],
        version: "0.0.2",
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x00ee], {manufacturerCode: manufacturerCode}); // Read OTA data; makes the device expose more attributes related to OTA
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x010c], {manufacturerCode: manufacturerCode}); // Read motion sensitivity
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0142], {manufacturerCode: manufacturerCode}); // Read current presence
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x014f], {manufacturerCode: manufacturerCode}); // Read current PIR interval
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0197], {manufacturerCode: manufacturerCode}); // Read current absence delay timer value
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x019a], {manufacturerCode: manufacturerCode}); // Read detection range
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x00f7], {manufacturerCode: manufacturerCode}); // Read battery data; firmware 0.0.0_6542 does not push the 0x00F7 struct on its own

            // Configure reporting so presence (0x0142) and PIR detection (0x014d) update autonomously.
            await reporting.bind(endpoint, coordinatorEndpoint, ["manuSpecificLumi"]);
            await endpoint.configureReporting<"manuSpecificLumi", ManuSpecificLumi>(
                "manuSpecificLumi",
                [
                    {attribute: {ID: 0x0142, type: Zcl.DataType.UINT8}, minimumReportInterval: 0, maximumReportInterval: 3600, reportableChange: 1},
                    {attribute: {ID: 0x014d, type: Zcl.DataType.UINT8}, minimumReportInterval: 0, maximumReportInterval: 3600, reportableChange: 1},
                ],
                {manufacturerCode: manufacturerCode},
            );
        },
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumi.lumiModernExtend.lumiPreventLeave(),
            m.quirkCheckinInterval("1_HOUR"), // No genPollCtrl; gives the request queue a lifetime so fp300BatteryPoll's queued read survives until the device wakes
            lumi.lumiModernExtend.lumiBattery({
                voltageAttribute: 0x0017, // Attribute: 23 (battery voltage in mV)
                percentageAttribute: 0x0018, // Attribute: 24 (battery percentage, the device's own gauge; tracks discharge consistently with attribute 23)
            }),
            lumi.lumiModernExtend.fp300BatteryPoll(),
            lumi.lumiModernExtend.fp1ePresence(),
            lumi.lumiModernExtend.fp300PIRDetection(),

            m.enumLookup<"manuSpecificLumi", ManuSpecificLumi>({
                name: "presence_detection_options",
                lookup: {both: 0, mmwave: 1, pir: 2},
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0199, type: Zcl.DataType.UINT8}, // Attribute: 409
                description: "Presence detection sensor type",
                zigbeeCommandOptions: {manufacturerCode},
            }),

            lumi.lumiModernExtend.fp1eAIInterference(),
            lumi.lumiModernExtend.fp1eAdaptiveSensitivity(),

            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "absence_delay_timer",
                valueMin: 1,
                valueMax: 300,
                valueStep: 1,
                scale: 1,
                unit: "sec",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0197, type: Zcl.DataType.UINT32}, // Attribute: 407
                description: "Value for delay before the device reports absence when no presence is detected",
                zigbeeCommandOptions: {manufacturerCode},
            }),

            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "pir_detection_interval",
                valueMin: 2, // Min: 2S
                valueMax: 300, // Max: 300s
                valueStep: 1, // Step: 1s
                scale: 1,
                unit: "sec",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x014f, type: Zcl.DataType.UINT16}, // Attribute: 335
                description: "Higher detection frequency results in higher accuracy but lower battery life.",
                zigbeeCommandOptions: {manufacturerCode},
            }),

            m.illuminance(),
            m.humidity(),
            m.temperature(),
            lumi.lumiModernExtend.fp1eSpatialLearning(),
            lumi.lumiModernExtend.fp1eRestartDevice(),
            m.identify(),

            // Sampling parameters
            m.enumLookup<"manuSpecificLumi", ManuSpecificLumi>({
                name: "temp_and_humidity_sampling",
                lookup: {off: 0, low: 1, medium: 2, high: 3, custom: 4},
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0170, type: Zcl.DataType.UINT8}, // Attribute: 368
                description:
                    "Sampling time frequency, increasing affects battery life. Setting to custom allows specifying period, interval & threshold.",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "temp_and_humidity_sampling_period",
                valueMin: 0.5, // Min: 500ms
                valueMax: 3600, // Max: 1h = 3600s
                valueStep: 0.5, // Step: 500ms
                scale: 1000,
                unit: "sec",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0162, type: Zcl.DataType.UINT32}, // Attribute: 354
                description: "How often temp & humidity readings are taken on the device when in custom mode.",
                zigbeeCommandOptions: {manufacturerCode},
            }),

            // Temperature
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "temp_reporting_interval",
                valueMin: 600, // Min: 10min = 600s
                valueMax: 3600, // Max: 1h = 3600s
                valueStep: 600, // Step: 10min = 600s
                scale: 1000,
                unit: "sec",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0163, type: Zcl.DataType.UINT32}, // Attribute: 355
                description: "Custom time interval for temperature data reporting.",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "temp_reporting_threshold",
                valueMin: 0.2, // Min: 0,2 C
                valueMax: 3, // Max: 3,0 C
                valueStep: 0.1, // Step: 0,1 C
                scale: 100,
                unit: "°C",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0164, type: Zcl.DataType.UINT16}, // Attribute: 356
                description: "Reporting will trigger as temperature change reaches this value when in custom mode.",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.enumLookup<"manuSpecificLumi", ManuSpecificLumi>({
                name: "temp_reporting_mode",
                lookup: {threshold: 1, "reporting interval": 2, "threshold and interval": 3},
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0165, type: Zcl.DataType.UINT8}, // Attribute: 357
                description: "Temperature reporting type when in custom mode.",
                zigbeeCommandOptions: {manufacturerCode},
            }),

            // Humidity
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "humidity_reporting_interval",
                valueMin: 600, // Min: 10min = 600s
                valueMax: 3600, // Max: 1h = 3600s
                valueStep: 600, // Step: 10min = 600s
                scale: 1000,
                unit: "sec",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x016a, type: Zcl.DataType.UINT32}, // Attribute: 362
                description: "Custom time interval for humidity data reporting.",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "humidity_reporting_threshold",
                valueMin: 2, // Min: 2%
                valueMax: 15, // Max: 15%
                valueStep: 0.5, // Step: 0,5%
                scale: 100,
                unit: "%",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x016b, type: Zcl.DataType.UINT16}, // Attribute: 363
                description: "Reporting will trigger as humidity change reaches this value when in custom mode.",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.enumLookup<"manuSpecificLumi", ManuSpecificLumi>({
                name: "humidity_report_mode",
                lookup: {threshold: 1, "reporting interval": 2, "threshold and interval": 3},
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x016c, type: Zcl.DataType.UINT8}, // Attribute: 364
                description: "Humidity reporting type when in custom mode.",
                zigbeeCommandOptions: {manufacturerCode},
            }),

            // Illuminance
            m.enumLookup<"manuSpecificLumi", ManuSpecificLumi>({
                name: "light_sampling",
                lookup: {off: 0, low: 1, medium: 2, high: 3, custom: 4},
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0192, type: Zcl.DataType.UINT8}, // Attribute: 402
                description:
                    "Sampling time frequency, increasing affects battery life. Setting to custom allows specifying period, interval & threshold.",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "light_sampling_period",
                valueMin: 0.5, // Min: 500ms
                valueMax: 3600, // Max: 1h = 3600s
                valueStep: 0.5, // Step: 500ms
                scale: 1000,
                unit: "sec",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0193, type: Zcl.DataType.UINT32}, // Attribute: 403
                description: "How often illumination readings are taken on the device when in custom mode.",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "light_reporting_interval",
                valueMin: 20, // Min: 20s
                valueMax: 3600, // Max: 1h = 3600s
                valueStep: 20, // Step: 20s
                scale: 1000,
                unit: "sec",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0194, type: Zcl.DataType.UINT32}, // attribute 404
                description: "Custom interval for illumination data reporting.",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "light_reporting_threshold",
                valueMin: 3, // Min: 3%
                valueMax: 20, /// Max: 20%
                valueStep: 0.5, // Step: 0,5%
                scale: 100,
                unit: "%",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0195, type: Zcl.DataType.UINT16}, // Attribute: 405
                description: "Reporting will trigger as illumination percentage change reaches this value when in custom mode.",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.enumLookup<"manuSpecificLumi", ManuSpecificLumi>({
                name: "light_report_mode",
                lookup: {threshold: 1, "reporting interval": 2, "threshold and interval": 3},
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0196, type: Zcl.DataType.UINT8}, // Attribute: 406
                description: "illumination reporting type when in custom mode.",
                zigbeeCommandOptions: {manufacturerCode},
            }),

            // Read current target distance
            lumi.lumiModernExtend.fp300TrackDistance(),
            lumi.lumiModernExtend.fp1eTargetDistance(), // Same attribute. Need to send 0x0198 to start tracking

            // Set detection range
            lumi.lumiModernExtend.fp300DetectionRange(),

            // LED Indicator
            lumi.lumiModernExtend.lumiLedDisabledNight(),
            lumi.lumiModernExtend.lumiLedDisabledNightTime(),

            // OTA
            m.quirkCheckinInterval("1_HOUR"),
            lumi.lumiModernExtend.lumiZigbeeOTA(),
        ],
    },
    {
        zigbeeModel: ["aqara.toilet.acn002", "lumi.sen_gas.hrcn01"], // The reason for adding lumi.sen_gas.hrcn01 is that the model number reported by a toilet is exactly this
        model: "ACN002",
        vendor: "Aqara",
        description: "Smart Toilet T1",
        fromZigbee: [lumi.fromZigbee.lumi_toilet],
        toZigbee: [lumi.toZigbee.lumi_toilet],
        exposes: [
            e.binary("lid_switch", ea.STATE_SET, "OPEN", "CLOSE").withDescription("Lid status"),
            e.binary("seat_switch", ea.STATE_SET, "OPEN", "CLOSE").withDescription("Seat status"),
            e.binary("night_light", ea.STATE_SET, "ON", "OFF").withDescription("Night light"),
            e
                .enum("seat_temp", ea.STATE_SET, ["Off", "Temp_31C", "Temp_33C", "Temp_35C", "Temp_37C", "Temp_39C"])
                .withDescription("Seat heating temperature"),
            e
                .enum("cleaning_mode", ea.STATE_SET, ["Stop", "Rear", "Rear_Moving", "Female", "Female_Moving", "Child"])
                .withDescription("Cleaning mode"),
            e
                .enum("water_temp", ea.STATE_SET, ["Off", "Temp_31C", "Temp_33C", "Temp_35C", "Temp_37C", "Temp_39C"])
                .withDescription("Cleaning water temperature"),
            e
                .enum("water_pressure", ea.STATE_SET, ["Weak", "Slightly_Weak", "Middle", "Slightly_Strong", "Strong"])
                .withDescription("Water pressure"),
            e
                .enum("nozzle_position", ea.STATE_SET, ["Back", "Slightly_Back", "Middle", "Slightly_Front", "Front"])
                .withDescription("Nozzle position"),
            e
                .enum("dryer_temp", ea.STATE_SET, ["Off", "Normal", "Low", "Mid_Low", "Middle", "Mid_High", "High"])
                .withDescription("Dryer wind temperature"),
            e.enum("nozzle_clean", ea.STATE_SET, ["Off", "Auto", "Manual"]).withDescription("Nozzle self-cleaning"),
            e.binary("occupancy_status", ea.STATE, true, false).withDescription("Occupancy status"),
            e.enum("stop_button", ea.SET, ["STOP"]).withDescription("Stop operation"),
            e.enum("flush_big", ea.SET, ["FLUSH"]).withDescription("Full flush"),
            e.enum("flush_small", ea.SET, ["FLUSH"]).withDescription("Small flush"),
            e.enum("foam_shield", ea.SET, ["RELEASE"]).withDescription("Release splash-proof foam"),
            e.binary("pre_mist_switch", ea.STATE_SET, "ON", "OFF").withDescription("Pre-mist when sitting").withCategory("config"),
            e.binary("auto_foam_on_sit", ea.STATE_SET, "ON", "OFF").withDescription("Automatic foam when sitting").withCategory("config"),
            e.binary("auto_foam_on_leave", ea.STATE_SET, "ON", "OFF").withDescription("Automatic foam when leaving").withCategory("config"),
            e.binary("child_seat_mode", ea.STATE_SET, "ON", "OFF").withDescription("Child seat mode").withCategory("config"),
            e.binary("foot_sensor_switch", ea.STATE_SET, "ON", "OFF").withDescription("Foot sensor").withCategory("config"),
            e.binary("auto_flush_after_leave", ea.STATE_SET, "ON", "OFF").withDescription("Auto flush after leaving").withCategory("config"),
            e.binary("beeper_switch", ea.STATE_SET, "ON", "OFF").withDescription("Beeper sound").withCategory("config"),
        ],
        extend: [lumi.modernExtend.addManuSpecificLumiCluster(), lumiZigbeeOTA(), m.forcePowerSource({powerSource: "Mains (single phase)"})],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0xfff1], {manufacturerCode: manufacturerCode});
        },
    },
    {
        zigbeeModel: ["lumi.sensor_occupy.acn1"],
        model: "FP310",
        vendor: "Aqara",
        description: "Presence sensor FP310",
        fromZigbee: [lumi.fromZigbee.lumi_specific],
        version: "0.0.1",
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x00ee], {manufacturerCode: manufacturerCode}); // Read OTA data; makes the device expose more attributes related to OTA
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x010c], {manufacturerCode: manufacturerCode}); // Read motion sensitivity
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0142], {manufacturerCode: manufacturerCode}); // Read current presence
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x0197], {manufacturerCode: manufacturerCode}); // Read current absence delay timer value
            await endpoint.read<"manuSpecificLumi", ManuSpecificLumi>("manuSpecificLumi", [0x019a], {manufacturerCode: manufacturerCode}); // Read detection range

            // Configure reporting so presence (0x0142) updates autonomously. Without this the CN firmware can stop
            // sending 0x0142 after idle while temp/humidity keep reporting (same class of bug as PS-S04D / #12383).
            await reporting.bind(endpoint, coordinatorEndpoint, ["manuSpecificLumi"]);
            await endpoint.configureReporting<"manuSpecificLumi", ManuSpecificLumi>(
                "manuSpecificLumi",
                [{attribute: {ID: 0x0142, type: Zcl.DataType.UINT8}, minimumReportInterval: 0, maximumReportInterval: 3600, reportableChange: 1}],
                {manufacturerCode: manufacturerCode},
            );
        },
        extend: [
            lumi.modernExtend.addManuSpecificLumiCluster(),
            lumi.lumiModernExtend.lumiPreventLeave(),
            lumi.lumiModernExtend.lumiBattery({
                voltageToPercentage: {min: 2850, max: 3000},
                voltageAttribute: 0x0017, // Attribute: 23
                //percentageAttribute: 0x0018 // Attribute: 24 // TODO: Should confirm to be sure
            }),
            lumi.lumiModernExtend.fp1ePresence(),
            m.illuminance(),
            m.humidity(),
            m.temperature(),
            m.enumLookup<"manuSpecificLumi", ManuSpecificLumi>({
                name: "presence_sensitivity",
                lookup: {low: 1, medium: 2, high: 3},
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x010c, type: Zcl.DataType.UINT8},
                description: "Presence Detection Sensitivity",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "absence_delay_timer",
                valueMin: 10,
                valueMax: 300,
                valueStep: 5,
                scale: 1,
                unit: "sec",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0197, type: Zcl.DataType.UINT32}, // Attribute: 407
                description: "Value for delay before the device reports absence when no presence is detected",
                zigbeeCommandOptions: {manufacturerCode},
            }),

            lumi.lumiModernExtend.fp1eSpatialLearning(),
            lumi.lumiModernExtend.fp1eRestartDevice(),

            // AI
            lumi.lumiModernExtend.fp1eAIInterference(),
            lumi.lumiModernExtend.fp1eAdaptiveSensitivity(),

            // Sampling parameters
            m.enumLookup<"manuSpecificLumi", ManuSpecificLumi>({
                name: "temp_and_humidity_sampling",
                lookup: {off: 0, low: 1, medium: 2, high: 3, custom: 4},
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0170, type: Zcl.DataType.UINT8}, // Attribute: 368
                description:
                    "Sampling time frequency, increasing affects battery life. Setting to custom allows specifying period, interval & threshold.",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "temp_and_humidity_sampling_period",
                valueMin: 0.5, // Min: 500ms
                valueMax: 3600, // Max: 1h = 3600s
                valueStep: 0.5, // Step: 500ms
                scale: 1000,
                unit: "sec",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0162, type: Zcl.DataType.UINT32}, // Attribute: 354
                description: "How often temp & humidity readings are taken on the device when in custom mode.",
                zigbeeCommandOptions: {manufacturerCode},
            }),

            // Temperature
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "temp_reporting_interval",
                valueMin: 600, // Min: 10min = 600s
                valueMax: 3600, // Max: 1h = 3600s
                valueStep: 600, // Step: 10min = 600s
                scale: 1000,
                unit: "sec",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0163, type: Zcl.DataType.UINT32}, // Attribute: 355
                description: "Custom time interval for temperature data reporting.",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "temp_reporting_threshold",
                valueMin: 0.2, // Min: 0,2 C
                valueMax: 3, // Max: 3,0 C
                valueStep: 0.1, // Step: 0,1 C
                scale: 100,
                unit: "°C",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0164, type: Zcl.DataType.UINT16}, // Attribute: 356
                description: "Reporting will trigger as temperature change reaches this value when in custom mode.",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.enumLookup<"manuSpecificLumi", ManuSpecificLumi>({
                name: "temp_reporting_mode",
                lookup: {threshold: 1, "reporting interval": 2, "threshold and interval": 3},
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0165, type: Zcl.DataType.UINT8}, // Attribute: 357
                description: "Temperature reporting type when in custom mode.",
                zigbeeCommandOptions: {manufacturerCode},
            }),

            // Humidity
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "humidity_reporting_interval",
                valueMin: 600, // Min: 10min = 600s
                valueMax: 3600, // Max: 1h = 3600s
                valueStep: 600, // Step: 10min = 600s
                scale: 1000,
                unit: "sec",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x016a, type: Zcl.DataType.UINT32}, // Attribute: 362
                description: "Custom time interval for humidity data reporting.",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "humidity_reporting_threshold",
                valueMin: 2, // Min: 2%
                valueMax: 15, // Max: 15%
                valueStep: 0.5, // Step: 0,5%
                scale: 100,
                unit: "%",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x016b, type: Zcl.DataType.UINT16}, // Attribute: 363
                description: "Reporting will trigger as humidity change reaches this value when in custom mode.",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.enumLookup<"manuSpecificLumi", ManuSpecificLumi>({
                name: "humidity_report_mode",
                lookup: {threshold: 1, "reporting interval": 2, "threshold and interval": 3},
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x016c, type: Zcl.DataType.UINT8}, // Attribute: 364
                description: "Humidity reporting type when in custom mode.",
                zigbeeCommandOptions: {manufacturerCode},
            }),

            // Illuminance
            m.enumLookup<"manuSpecificLumi", ManuSpecificLumi>({
                name: "light_sampling",
                lookup: {off: 0, low: 1, medium: 2, high: 3, custom: 4},
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0192, type: Zcl.DataType.UINT8}, // Attribute: 402
                description:
                    "Sampling time frequency, increasing affects battery life. Setting to custom allows specifying period, interval & threshold.",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "light_sampling_period",
                valueMin: 0.5, // Min: 500ms
                valueMax: 3600, // Max: 1h = 3600s
                valueStep: 0.5, // Step: 500ms
                scale: 1000,
                unit: "sec",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0193, type: Zcl.DataType.UINT32}, // Attribute: 403
                description: "How often illumination readings are taken on the device when in custom mode.",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "light_reporting_interval",
                valueMin: 20, // Min: 20s
                valueMax: 3600, // Max: 1h = 3600s
                valueStep: 20, // Step: 20s
                scale: 1000,
                unit: "sec",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0194, type: Zcl.DataType.UINT32}, // attribute 404
                description: "Custom interval for illumination data reporting.",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.numeric<"manuSpecificLumi", ManuSpecificLumi>({
                name: "light_reporting_threshold",
                valueMin: 3, // Min: 3%
                valueMax: 20, /// Max: 20%
                valueStep: 0.5, // Step: 0,5%
                scale: 100,
                unit: "%",
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0195, type: Zcl.DataType.UINT16}, // Attribute: 405
                description: "Reporting will trigger as illumination percentage change reaches this value when in custom mode.",
                zigbeeCommandOptions: {manufacturerCode},
            }),
            m.enumLookup<"manuSpecificLumi", ManuSpecificLumi>({
                name: "light_report_mode",
                lookup: {threshold: 1, "reporting interval": 2, "threshold and interval": 3},
                cluster: "manuSpecificLumi",
                attribute: {ID: 0x0196, type: Zcl.DataType.UINT8}, // Attribute: 406
                description: "illumination reporting type when in custom mode.",
                zigbeeCommandOptions: {manufacturerCode},
            }),

            // Read current target distance
            lumi.lumiModernExtend.fp300TrackDistance(),
            lumi.lumiModernExtend.fp1eTargetDistance(), // Same attribute. Need to send 0x0198 to start tracking

            // Set detection range
            fp310DetectionRange(),

            // LED Indicator
            lumi.lumiModernExtend.lumiLedDisabledNight(),
            lumi.lumiModernExtend.lumiLedDisabledNightTime(),

            m.identify(),
            // OTA
            m.quirkCheckinInterval("1_HOUR"),
            lumi.lumiModernExtend.lumiZigbeeOTA(),
        ],
    },
    {
        zigbeeModel: ["lumi.models.4447_8295"],
        model: "FP400",
        vendor: "Aqara",
        description: "Presence multi-sensor FP400",
        // A new patch version has Zigbee2MQTT configure sensors paired under an older one again.
        version: "0.0.1",
        extend: [
            // Its own clusters 0xFC0A-0xFC0C and 0x0080 (see lib/lumi.ts).
            lumi.lumiModernExtend.fp400AddClusters(),
            // 1 is the room and 2 the light sensor; 3-10 carry the sensor's own zones.
            m.deviceEndpoints({endpoints: {"1": 1, "2": 2, "3": 3, "4": 4, "5": 5, "6": 6, "7": 7, "8": 8, "9": 9, "10": 10}}),
            m.occupancy({endpointNames: ["1"]}),
            m.illuminance({endpointNames: ["2"], reporting: false}),
            ...lumi.lumiModernExtend.fp400Settings(),
            ...lumi.lumiModernExtend.fp400Room(),
            ...lumi.lumiModernExtend.fp400SoftwareZones(),
            ...lumi.lumiModernExtend.fp400Areas(),
            ...lumi.lumiModernExtend.fp400NativeZones(),
            m.identify(),
            lumi.lumiModernExtend.lumiZigbeeOTA(),
            // Herdsman cannot parse Aqara's 0x8A/0x8B frames and answers each with a Default Response (UNSUP_COMMAND):
            // 6,757 transmissions in 5 hours with two sensors tracking, one per position frame. The sensor sets Disable
            // Default Response on every other frame it sends (2026-11-12 logs), so it never needs one.
            m.skipDefaultResponse(),
        ],
    },
    {
        zigbeeModel: ["lumi.models.4447_6207"],
        model: "LB-L18D",
        vendor: "Aqara",
        description: "Floor lamp T1",
        whiteLabel: [{vendor: "Aqara", model: "LB-L18E"}],
        extend: [
            m.identify(),
            // No hue/saturation attributes and triggerEffect is ignored
            m.light({colorTemp: {range: [111, 500]}, color: {modes: ["xy"]}, effect: false}),
            lumi.lumiModernExtend.lumiOffOnDuration(),
            lumi.lumiModernExtend.lumiOnOffDuration(),
            ...lumiLightScene(),
            lumiLightSegments(18),
            lumi.lumiModernExtend.lumiZigbeeOTA(),
        ],
    },
    {
        zigbeeModel: ["lumi.models.4447_6205"],
        model: "LB-L13D",
        vendor: "Aqara",
        description: "Outdoor string lights H1",
        extend: [m.identify(), m.light({colorTemp: {range: [111, 500]}, color: {modes: ["xy"]}}), ...lumiLightScene()],
    },
    {
        zigbeeModel: ["lumi.models.4447_6206"],
        model: "LB-L15D",
        vendor: "Aqara",
        description: "Permanent outdoor lights H1",
        whiteLabel: [
            {vendor: "Aqara", model: "LB-L16D", description: "Permanent outdoor lights H1 (30 m)"},
            {vendor: "Aqara", model: "LB-L17D", description: "Permanent outdoor lights H1 (45 m)"},
        ],
        extend: [m.identify(), m.light({colorTemp: {range: [111, 500]}, color: {modes: ["xy"]}}), ...lumiLightScene()],
    },
    {
        zigbeeModel: ["lumi.models.4447_6213"],
        model: "LS-L08D",
        vendor: "Aqara",
        description: "LED downlight T2 RGB CCT",
        extend: [m.identify(), m.light({colorTemp: {range: [111, 500]}, color: {modes: ["xy", "hs"]}}), lumi.lumiModernExtend.lumiZigbeeOTA()],
        whiteLabel: [{vendor: "Aqara", model: "LS-L08E"}],
    },
    {
        zigbeeModel: ["lumi.models.4447_6212"],
        model: "LS-L05E",
        vendor: "Aqara",
        description: "LED strip T2",
        extend: [m.identify(), m.light({colorTemp: {range: [111, 500]}, color: {modes: ["xy", "hs"]}}), lumi.lumiModernExtend.lumiZigbeeOTA()],
    },
];
