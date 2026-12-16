import {Zcl} from "zigbee-herdsman";
import type {MiboxerZone} from "zigbee-herdsman/dist/zspec/zcl/definition/tstype";
import * as fz from "../converters/fromZigbee";
import * as tz from "../converters/toZigbee";
import * as libColor from "../lib/color";
import * as constants from "./constants";
import * as exposes from "./exposes";
import {logger} from "./logger";
import * as modernExtend from "./modernExtend";
import * as globalStore from "./store";
import type {
    DefinitionExposesFunction,
    Expose,
    Fz,
    KeyValue,
    KeyValueAny,
    KeyValueNumberString,
    KeyValueString,
    ModernExtend,
    Publish,
    Range,
    Tuya,
    Tz,
    Zh,
} from "./types";
import * as utils from "./utils";
import {configureSetPowerSourceWhenUnknown} from "./utils";

// import {Color} from './color';

const NS = "zhc:tuya";
const e = exposes.presets;
const ea = exposes.access;

interface ThermostatScheduleTemperatureOptions {
    scale?: number;
    minTemperature?: number;
    maxTemperature?: number;
}

interface KeyValueStringEnum {
    [s: string]: Enum;
}

export interface TuyaClosuresWindowCovering {
    attributes: {
        tuyaMovingState: number;
        tuyaCalibration: number;
        tuyaMotorReversal: number;
        moesCalibrationTime: number;
        tuyaSwitchType: number;
    };
    commands: never;
    commandResponses: never;
}

export interface TuyaGenBasic {
    attributes: never;
    commands: {
        tuyaSetup: Record<string, never>;
    };
    commandResponses: never;
}

export interface TuyaGenGroups {
    attributes: never;
    commands: {
        miboxerSetZones: {
            zones: MiboxerZone[];
        };
    };
    commandResponses: never;
}

export interface TuyaGenOnOff {
    attributes: {
        tuyaBacklightSwitch: number;
        tuyaBacklightMode: number;
        moesStartUpOnOff: number;
        tuyaOperationMode: number;
    };
    commands: {
        tuyaCountdown: {data: Buffer};
        tuyaAction2: {
            value: number;
        };
        tuyaAction: {
            value: number;
            data: Buffer;
        };
    };
    commandResponses: never;
}

export interface TuyaGenLevelCtrl {
    attributes: never;
    commands: {
        moveToLevelTuya: {
            level: number;
            transtime: number;
        };
    };
    commandResponses: never;
}

export interface TuyaLightingColorCtrl {
    attributes: {
        tuyaRgbMode: number;
        tuyaBrightness: number;
    };
    commands: {
        tuyaMoveToHueAndSaturationBrightness: {
            hue: number;
            saturation: number;
            transtime: number;
            brightness: number;
        };
        tuyaSetMinimumBrightness: {
            minimum: number;
        };
        tuyaMoveToHueAndSaturationBrightness2: {
            hue: number;
            saturation: number;
            brightness: number;
        };
        tuyaRgbMode: {
            enable: number;
        };
        tuyaOnStartUp: {
            mode: number;
            data: number[];
        };
        tuyaDoNotDisturb: {
            enable: number;
        };
        tuyaSceneData: {
            data: Buffer;
        };
        tuyaOnOffTransitionTime: {
            unknown: number;
            onTransitionTime: number;
            offTransitionTime: number;
        };
    };
    commandResponses: never;
}

export interface ManuSpecificTuya2 {
    attributes: {
        alarmTemperatureMax: number;
        alarmTemperatureMin: number;
        alarmHumidityMax: number;
        alarmHumidityMin: number;
        alarmHumidity: number;
        alarmTemperature: number;
        unknown: number;
    };
    commands: never;
    commandResponses: never;
}

export interface ManuSpecificTuya3 {
    attributes: {
        powerOnBehavior: number;
        switchMode: number;
        switchType: number;
    };
    commands: {
        setOptions1: {
            data: Buffer;
        };
        setOptions2: {
            data: Buffer;
        };
        setOptions3: {
            data: Buffer;
        };
    };
    commandResponses: never;
}
interface Tuya4 {
    attributes: {
        // biome-ignore lint/style/useNamingConvention: TODO
        random_timing: string;
        // biome-ignore lint/style/useNamingConvention: TODO
        cycle_timing: string;
        inching: string;
    };
    commands: {
        setRandomTiming: {payload: Buffer};
        setCycleTiming: {payload: Buffer};
        setInchingSwitch: {payload: Buffer};
    };
    commandResponses: never;
}

export interface InchingInput {
    state?: string;
    minutes?: number;
    seconds?: number;
}

export interface InchingMetaState {
    state: {
        inching?: {
            state: string;
            minutes: number;
            seconds: number;
        };
        [key: string]: unknown;
    };
}

export interface AlarmSet1Input {
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    leakage_current_alarm?: string;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    leakage_current_threshold?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    device_temperature_alarm?: string;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    device_temperature_threshold?: number;
    [key: string]: string | number | undefined;
}

export interface AlarmSet1MetaState extends Tz.Meta {
    state: {
        // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
        alarm_set_1?: AlarmSet1Input;
        [key: string]: unknown;
    };
}

export interface AlarmSet1BInput {
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    rs485_baud_rate_enabled?: string;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    rs485_baud_rate?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    rs485_address_enabled?: string;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    rs485_address?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    rs485_data_format_enabled?: string;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    rs485_data_format?: string | number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    high_power_alarm?: string;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    high_power_threshold?: number;
    [key: string]: string | number | undefined;
}

export interface AlarmSet1BMetaState extends Tz.Meta {
    state: {
        // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
        alarm_set_1?: AlarmSet1BInput;
        [key: string]: unknown;
    };
}

export interface AlarmSet2Input {
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    over_current_alarm?: string;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    over_current_threshold?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    unbalanced_load_alarm?: string;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    unbalanced_load_threshold?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    over_voltage_alarm?: string;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    over_voltage_threshold?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    under_voltage_alarm?: string;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    under_voltage_threshold?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    phase_loss_alarm?: string;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    negative_active_power_alarm?: string;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    data_reporting_frequency?: string;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    data_reporting_interval?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    device_locating_control?: string;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    device_locating_threshold?: number;
    [key: string]: string | number | undefined;
}

export interface AlarmSet2MetaState extends Tz.Meta {
    state: {
        // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
        alarm_set_2?: AlarmSet2Input;
        [key: string]: unknown;
    };
}

export interface AlarmSet3Input {
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    lost_flow_alarm?: string;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    lost_flow_threshold?: number;
    [key: string]: string | number | undefined;
}

export interface AlarmSet3MetaState {
    state: {
        // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
        alarm_set_3?: AlarmSet3Input;
        [key: string]: unknown;
    };
}

export const circuitBreakerFaultList = [
    "short_circuit",
    "surge",
    "overload",
    "leakage_current",
    "temperature",
    "fire",
    "high_power",
    "self_test",
    "over_current",
    "unbalance",
    "over_voltage",
    "under_voltage",
    "miss_phase",
    "outage",
    "magnetism", // or negative_power
    "credit",
    "no_balance",
];

export const dataTypes = {
    raw: 0, // [ bytes ]
    bool: 1, // [0/1]
    number: 2, // [ 4 byte value ]
    string: 3, // [ N byte string ]
    enum: 4, // [ 0-255 ]
    bitmap: 5, // [ 1,2,4 bytes ] as bits
};

export interface TuyaWeatherCondition {
    sunny?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    heavy_rain?: number;
    cloudy?: number;
    sandstorm?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    light_snow?: number;
    snow?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    freezing_fog?: number;
    rainstorm?: number;
    shower?: number;
    dust?: number;
    spit?: number;
    sleet?: number;
    yin?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    freezing_rain?: number;
    rain?: number;
    fog?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    heavy_shower?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    heavy_snow?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    heavy_downpour?: number;
    blizzard?: number;
    hailstone?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    snow_shower?: number;
    haze?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    thunder_shower?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    floating_dust?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    thunder_and_lighting?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    dust_storm?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    light_shower?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    rain_and_snow?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    dust_bowl?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    ice_pellets?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    strong_dust_storms?: number;
    sandy?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    light_to_moderate_rain?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    mostly_sunny?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    very_heavy_rain?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    ice_pod?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    light_to_moderate_snow?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    few_clouds?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    light_snow_showers?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    moderate_snow?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    icy_needles?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    thunderstorm_with_ice_pods?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    light_rain?: number;
    thunder?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    moderate_rain?: number;
    thunderstorm?: number;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    moderate_to_heavy_rain?: number;
}

export const M8ProTuyaWeatherCondition: TuyaWeatherCondition = {
    sunny: 100,
    heavy_rain: 101,
    cloudy: 102,
    sandstorm: 103,
    light_snow: 104,
    snow: 105,
    freezing_fog: 106,
    rainstorm: 107,
    shower: 108,
    dust: 109,
    spit: 112,
    sleet: 113,
    yin: 114,
    freezing_rain: 115,
    rain: 118,
    fog: 121,
    heavy_shower: 123,
    heavy_snow: 124,
    heavy_downpour: 125,
    blizzard: 126,
    hailstone: 127,
    snow_shower: 130,
    haze: 140,
    thunder_shower: 143,
};

export const F3ProTuyaWeatherCondition: TuyaWeatherCondition = {
    heavy_rain: 101,
    thunderstorm: 102,
    dust_storm: 103,
    light_snow: 104,
    snow: 105,
    freezing_fog: 106,
    shower: 108,
    floating_dust: 109,
    thunder_and_lighting: 110,
    light_shower: 111,
    rain: 112,
    rain_and_snow: 113,
    dust_bowl: 114,
    ice_pellets: 115,
    strong_dust_storms: 116,
    sandy: 117,
    light_to_moderate_rain: 118,
    mostly_sunny: 119,
    sunny: 120,
    haze: 121,
    heavy_shower: 123,
    heavy_snow: 124,
    very_heavy_rain: 125,
    blizzard: 126,
    ice_pod: 127,
    light_to_moderate_snow: 128,
    few_clouds: 129,
    light_snow_showers: 130,
    moderate_snow: 131,
    cloudy: 132,
    icy_needles: 133,
    thunderstorm_with_ice_pods: 136,
    freezing_rain: 137,
    snow_shower: 138,
    light_rain: 139,
    thunder: 140,
    moderate_rain: 141,
    moderate_to_heavy_rain: 144,
};

export enum TuyaWeatherID {
    Temperature = 0x01,
    Humidity = 0x02,
    Condition = 0x03,
}

export type ThermostatSchedule = KeyValue & {
    enabled: boolean;
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    work_mode: "cooling" | "heating";
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    temperature_f: number;
    start: {
        hour: number;
        minute: number;
    };
    end: {
        hour: number;
        minute: number;
    };
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    week_days: {
        sunday: boolean;
        monday: boolean;
        tuesday: boolean;
        wednesday: boolean;
        thursday: boolean;
        friday: boolean;
        saturday: boolean;
    };
};

export type FromValue = string | number[] | Uint8Array;

export function convertBufferToNumber(chunks: Buffer | number[], signed = true) {
    // Input:           max 4 bytes in big-endian order
    // Output signed:   int32 encoded with 2s complement
    // Output unsigned: uint32
    //
    // Examples:
    // [  1,   2,   3,   4] -> [0x01, 0x02, 0x03, 0x04] -> 0x01020304
    // -> +16909060 signed / unsigned
    // [255, 255, 255, 254] -> [0xFF, 0xFF, 0xFF, 0xFE] -> 0xFFFFFFFE
    // -> -2 signed / +4294967294 unsigned

    let value = 0;
    for (let i = 0; i < chunks.length; i++) {
        value = value << 8;
        value += chunks[i];
    }

    if (!signed) return value >>> 0;

    return value;
}

function convertStringToHexArray(value: string) {
    const asciiKeys = [];
    for (let i = 0; i < value.length; i++) {
        asciiKeys.push(value[i].charCodeAt(0));
    }
    return asciiKeys;
}

export function getDataValue(dpValue: Tuya.DpValue) {
    let dataString = "";
    switch (dpValue.datatype) {
        case dataTypes.raw:
            return dpValue.data;
        case dataTypes.bool:
            return dpValue.data[0] === 1;
        case dataTypes.number:
            return convertBufferToNumber(dpValue.data);
        case dataTypes.string:
            // Don't use .map here, doesn't work: https://github.com/Koenkk/zigbee-herdsman-converters/pull/1799/files#r530377091
            for (let i = 0; i < dpValue.data.length; ++i) {
                dataString += String.fromCharCode(dpValue.data[i]);
            }
            return dataString;
        case dataTypes.enum:
            return dpValue.data[0];
        case dataTypes.bitmap:
            return convertBufferToNumber(dpValue.data);
    }
}

export function convertDecimalValueTo4ByteHexArray(value: number) {
    // Input: int32 or uint32
    // Output: 4 bytes in big-endian order
    //
    // Examples:
    //          +2 -> 0x00000002 -> [0x00, 0x00, 0x00, 0x02] -> [  0,   0,   0,   2]
    // +4294967294 -> 0XFFFFFFFE -> [0xFF, 0xFF, 0xFF, 0xFE] -> [255, 255, 255, 254]
    //          -2 -> 0xFFFFFFFE -> [0xFF, 0xFF, 0xFF, 0xFE] -> [255, 255, 255, 254]

    // Scaled values can carry floating point noise (e.g. 1.12 * 100 = 112.00000000000001)
    let intValue = Math.round(value);

    // Encode negative values as 2s complement
    if (intValue < 0) {
        intValue = 0x100000000 + intValue;
    }
    const hexValue = Number(intValue).toString(16).padStart(8, "0");
    const chunk1 = hexValue.substring(0, 2);
    const chunk2 = hexValue.substring(2, 4);
    const chunk3 = hexValue.substring(4, 6);
    const chunk4 = hexValue.substring(6);
    return [chunk1, chunk2, chunk3, chunk4].map((hexVal) => Number.parseInt(hexVal, 16));
}

function convertDecimalValueTo2ByteHexArray(value: number) {
    const hexValue = Number(value).toString(16).padStart(4, "0");
    const chunk1 = hexValue.substring(0, 2);
    const chunk2 = hexValue.substring(2);
    return [chunk1, chunk2].map((hexVal) => Number.parseInt(hexVal, 16));
}

/**
 * Example: 101 = 1×64 + 2×16 + 5×1 -> v1.2.5
 *
 * Bits: 7-6 = major, 5-4 = minor, 3-0 = patch
 */
function decodeTuyaVersion(value: number) {
    const major = value >> 6;
    const minor = (value & 0b00110000) >> 4;
    const patch = value & 0b00001111;

    return `${major}.${minor}.${patch}`;
}

// Return `seq` - transaction ID for handling concrete response
export async function sendDataPoints(entity: Zh.Endpoint | Zh.Group, dpValues: Tuya.DpValue[], cmd = "dataRequest", seq?: number) {
    if (seq === undefined) {
        seq = globalStore.getValue(entity, "sequence", 0);
        globalStore.putValue(entity, "sequence", (seq + 1) % 0xffff);
    }

    await entity.command("manuSpecificTuya", cmd as "dataRequest", {seq, dpValues}, {disableDefaultResponse: true});
    return seq;
}

export function dpValueFromNumberValue(dp: number, value: number) {
    return {dp, datatype: dataTypes.number, data: Buffer.from(convertDecimalValueTo4ByteHexArray(value))};
}

export function dpValueFromBool(dp: number, value: boolean) {
    return {dp, datatype: dataTypes.bool, data: Buffer.from([value ? 1 : 0])};
}

export function dpValueFromEnum(dp: number, value: number) {
    return {dp, datatype: dataTypes.enum, data: Buffer.from([value])};
}

export function dpValueFromString(dp: number, string: string) {
    return {dp, datatype: dataTypes.string, data: Buffer.from(convertStringToHexArray(string))};
}

export function dpValueFromRaw(dp: number, rawBuffer: Buffer) {
    return {dp, datatype: dataTypes.raw, data: rawBuffer};
}

function dpValueFromBitmap(dp: number, bitmapBuffer: number) {
    return {dp, datatype: dataTypes.bitmap, data: Buffer.from([bitmapBuffer])};
}

export async function sendDataPointValue(entity: Zh.Group | Zh.Endpoint, dp: number, value: number, cmd?: string, seq?: number) {
    return await sendDataPoints(entity, [dpValueFromNumberValue(dp, value)], cmd, seq);
}

export async function sendDataPointBool(entity: Zh.Group | Zh.Endpoint, dp: number, value: boolean, cmd?: string, seq?: number) {
    return await sendDataPoints(entity, [dpValueFromBool(dp, value)], cmd, seq);
}

export async function sendDataPointEnum(entity: Zh.Group | Zh.Endpoint, dp: number, value: number, cmd?: string, seq?: number) {
    return await sendDataPoints(entity, [dpValueFromEnum(dp, value)], cmd, seq);
}

export async function sendDataPointRaw(entity: Zh.Group | Zh.Endpoint, dp: number, value: Buffer, cmd?: string, seq?: number) {
    return await sendDataPoints(entity, [dpValueFromRaw(dp, value)], cmd, seq);
}

export async function sendDataPointBitmap(entity: Zh.Group | Zh.Endpoint, dp: number, value: number, cmd?: string, seq?: number) {
    return await sendDataPoints(entity, [dpValueFromBitmap(dp, value)], cmd, seq);
}

export async function sendDataPointStringBuffer(entity: Zh.Group | Zh.Endpoint, dp: number, value: string, cmd?: string, seq?: number) {
    return await sendDataPoints(entity, [dpValueFromString(dp, value)], cmd, seq);
}

const tuyaExposes = {
    alarmTime: () =>
        e
            .numeric("alarm_time", ea.STATE_SET)
            .withUnit("s")
            .withValueMin(1)
            .withValueMax(180)
            .withValueStep(1)
            .withDescription("Alarm time")
            .withCategory("config"),
    alarmMode: () => e.enum("alarm_mode", ea.STATE_SET, ["arm", "silent", "disarm"]).withDescription("Alarm work mode").withCategory("config"),
    alarmStatus: () => e.enum("alarm_status", ea.STATE, ["normal", "alarm"]).withDescription("Indicates when vibration is detected"),
    dismissAlarm: () => e.enum("dismiss_alarm", ea.STATE_SET, ["DISMISS"]).withDescription("Stop the buzzer for the current alarm"),
    sensitivity: () =>
        e.enum("sensitivity", ea.STATE_SET, ["low", "middle", "high"]).withDescription("Sensitivity level of the sensor").withCategory("config"),
    lightType: () => e.enum("light_type", ea.STATE_SET, ["led", "incandescent", "halogen"]).withDescription("Type of light attached to the device"),
    lightBrightnessWithMinMax: () =>
        e
            .light_brightness()
            .withMinBrightness()
            .withMaxBrightness()
            .setAccess("state", ea.STATE_SET)
            .setAccess("brightness", ea.STATE_SET)
            .setAccess("min_brightness", ea.STATE_SET)
            .setAccess("max_brightness", ea.STATE_SET),
    lightBrightness: () => e.light_brightness().setAccess("state", ea.STATE_SET).setAccess("brightness", ea.STATE_SET),
    countdown: () =>
        e
            .numeric("countdown", ea.STATE_SET)
            .withValueMin(0)
            .withValueMax(43200)
            .withValueStep(1)
            .withUnit("s")
            .withDescription("Toggle the device after a set duration (one time action)"),
    countdown_min: () =>
        e
            .numeric("countdown", ea.STATE_SET)
            .withValueMin(1)
            .withValueMax(240)
            .withValueStep(1)
            .withUnit("min")
            .withDescription("Turn off the sprinkler after set duration (one time action)"),
    on_with_countdown: () =>
        e
            .numeric("on_with_countdown", ea.STATE_SET)
            .withValueMin(1)
            .withValueMax(240)
            .withValueStep(1)
            .withUnit("min")
            .withDescription("Turn on the sprinkler and start countdown"),
    countdown_left: () =>
        e
            .numeric("countdown_left", ea.STATE)
            .withValueMin(0)
            .withValueMax(240)
            .withValueStep(1)
            .withUnit("min")
            .withDescription("Time left in the countdown"),
    single_watering_duration: () => e.numeric("single_watering_duration", ea.STATE).withDescription("Duration of last watering").withUnit("s"),
    flow_switch: () =>
        e
            .binary("flow_switch", ea.STATE_SET, "ON", "OFF")
            .withDescription("Enables water flow measurement, and automatically turn off the sprinkler when flow is 0 for ~30s"),
    quantitative_watering: () =>
        e
            .numeric("quantitative_watering", ea.STATE_SET)
            .withValueMin(1)
            .withValueMax(10000)
            .withValueStep(1)
            .withUnit("L")
            .withDescription("Turn on the sprinkler with a set amount of water"),
    single_watering_amount: () => e.numeric("single_watering_amount", ea.STATE).withUnit("L").withDescription("Quantity of last watering"),
    surplus_flow: () => e.numeric("surplus_flow", ea.STATE).withUnit("L").withDescription("Remaining amount"),
    water_total: () => e.numeric("water_total", ea.STATE).withUnit("L").withValueMin(0).withValueStep(0.001).withDescription("Total watering amount"),
    water_current: () =>
        e.numeric("water_current", ea.STATE).withUnit("L/min").withValueMin(0).withValueStep(0.001).withDescription("Current water flow"),
    water_total_reset: () =>
        e.enum("water_total_reset", ea.STATE_SET, ["reset"]).withDescription("Reset the stored watering amount to 0").withCategory("config"),
    refresh: () => e.enum("refresh", ea.STATE_SET, ["refresh"]).withDescription("Refresh the device status").withCategory("config"),
    status_sprinkler: () =>
        e.enum("status", ea.STATE, ["off", "on_auto", "button_locked", "on_manual_app", "on_manual_button"]).withDescription("Status"),
    switch: () => e.switch().setAccess("state", ea.STATE_SET),
    selfTest: () => e.binary("self_test", ea.STATE_SET, true, false).withDescription("Indicates whether the device is being self-tested"),
    selfTestResult: () =>
        e.enum("self_test_result", ea.STATE, ["checking", "success", "failure", "others"]).withDescription("Result of the self-test"),
    fault: () => e.binary("fault", ea.STATE, true, false).withDescription("Indicates whether a fault was detected").withCategory("diagnostic"),
    faultAlarm: () => e.binary("fault_alarm", ea.STATE, true, false).withDescription("Indicates whether a fault was detected"),
    silence: () => e.binary("silence", ea.STATE_SET, true, false).withDescription("Silence the alarm"), // current alarm or all alarms?
    silentMode: () => e.binary("silent_mode", ea.STATE_SET, "ON", "OFF").withDescription("Mute the buzzer for all alarms").withCategory("config"),
    frostProtection: (extraNote = "") =>
        e
            .binary("frost_protection", ea.STATE_SET, "ON", "OFF")
            .withDescription(`When Anti-Freezing function is activated, the temperature in the house is kept at 8 °C.${extraNote}`),
    errorStatus: () => e.numeric("error_status", ea.STATE).withDescription("Error status"),
    scheduleAllDays: (access: number, example: string) =>
        ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].map((day) =>
            e.text(`schedule_${day}`, access).withDescription(`Schedule for ${day}, example: "${example}"`),
        ),
    temperatureUnit: () => e.enum("temperature_unit", ea.STATE_SET, ["celsius", "fahrenheit"]).withDescription("Temperature unit"),
    temperatureCalibration: () =>
        e
            .numeric("temperature_calibration", ea.STATE_SET)
            .withValueMin(-2.0)
            .withValueMax(2.0)
            .withValueStep(0.1)
            .withUnit("°C")
            .withDescription("Temperature calibration"),
    humidityCalibration: () =>
        e
            .numeric("humidity_calibration", ea.STATE_SET)
            .withValueMin(-30)
            .withValueMax(30)
            .withValueStep(1)
            .withUnit("%")
            .withDescription("Humidity calibration"),
    soilCalibration: () =>
        e
            .numeric("soil_calibration", ea.STATE_SET)
            .withLabel("Soil moisture calibration")
            .withValueMin(-30)
            .withValueMax(30)
            .withValueStep(1)
            .withUnit("%")
            .withDescription("Offset for measured soil moisture"),
    temperatureSampling: () =>
        e
            .numeric("temperature_sampling", ea.STATE_SET)
            .withValueMin(5)
            .withValueMax(3600)
            .withValueStep(1)
            .withUnit("s")
            .withDescription("Air temperature and humidity sampling"),
    soilSampling: () =>
        e
            .numeric("soil_sampling", ea.STATE_SET)
            .withLabel("Soil sampling interval")
            .withValueMin(5)
            .withValueMax(3600)
            .withValueStep(1)
            .withUnit("s")
            .withDescription("Time interval between soil samplings"),
    soilWarning: () =>
        e
            .numeric("soil_warning", ea.STATE_SET)
            .withValueMin(0)
            .withValueMax(100)
            .withValueStep(1)
            .withUnit("%")
            .withDescription("Soil water shortage humidity value"),
    gasValue: () => e.numeric("gas_value", ea.STATE).withDescription("Measured gas concentration"),
    energyWithPhase: (phase: string) =>
        e.numeric(`energy_${phase}`, ea.STATE).withUnit("kWh").withDescription(`Sum of consumed energy (phase ${phase.toUpperCase()})`),
    energyProducedWithPhase: (phase: string) =>
        e.numeric(`energy_produced_${phase}`, ea.STATE).withUnit("kWh").withDescription(`Sum of produced energy (phase ${phase.toUpperCase()})`),
    energyFlowWithPhase: (phase: string, more: [string]) =>
        e
            .enum(`energy_flow_${phase}`, ea.STATE, ["consuming", "producing", ...more])
            .withDescription(`Direction of energy (phase ${phase.toUpperCase()})`),
    voltageWithPhase: (phase: string) =>
        e.numeric(`voltage_${phase}`, ea.STATE).withUnit("V").withDescription(`Measured electrical potential value (phase ${phase.toUpperCase()})`),
    powerWithPhase: (phase: string) =>
        e.numeric(`power_${phase}`, ea.STATE).withUnit("W").withDescription(`Instantaneous measured power (phase ${phase.toUpperCase()})`),
    currentWithPhase: (phase: string) =>
        e
            .numeric(`current_${phase}`, ea.STATE)
            .withUnit("A")
            .withDescription(`Instantaneous measured electrical current (phase ${phase.toUpperCase()})`),
    powerFactorWithPhase: (phase: string) =>
        e
            .numeric(`power_factor_${phase}`, ea.STATE)
            .withUnit("%")
            .withDescription(`Instantaneous measured power factor (phase ${phase.toUpperCase()})`),
    switchType: () => e.enum("switch_type", ea.ALL, ["toggle", "state", "momentary"]).withDescription("Type of the switch").withCategory("config"),
    switchTypeCurtain: () =>
        e
            .enum("switch_type_curtain", ea.ALL, ["flip-switch", "sync-switch", "button-switch", "button2-switch"])
            .withDescription("External switch type")
            .withCategory("config"),
    switchTypeButton: () =>
        e.enum("switch_type_button", ea.ALL, ["release", "press"]).withDescription("Determines when the button actuates").withCategory("config"),
    backlightModeLowMediumHigh: () =>
        e.enum("backlight_mode", ea.ALL, ["low", "medium", "high"]).withDescription("Intensity of the backlight").withCategory("config"),
    backlightModeOffNormalInverted: () =>
        e.enum("backlight_mode", ea.ALL, ["off", "normal", "inverted"]).withDescription("Mode of the backlight").withCategory("config"),
    backlightModeOffOn: () => e.binary("backlight_mode", ea.ALL, "ON", "OFF").withDescription("Mode of the backlight").withCategory("config"),
    indicatorMode: () =>
        e.enum("indicator_mode", ea.ALL, ["off", "off/on", "on/off", "on"]).withDescription("LED indicator mode").withCategory("config"),
    indicatorModeNoneRelayPos: () =>
        e.enum("indicator_mode", ea.ALL, ["none", "relay", "pos"]).withDescription("Mode of the indicator light").withCategory("config"),
    powerOutageMemory: () =>
        e.enum("power_outage_memory", ea.ALL, ["on", "off", "restore"]).withDescription("Recover state after power outage").withCategory("config"),
    batteryState: () =>
        e.enum("battery_state", ea.STATE, ["low", "medium", "high"]).withDescription("State of the battery").withCategory("diagnostic"),
    doNotDisturb: () =>
        e
            .binary("do_not_disturb", ea.STATE_SET, true, false)
            .withDescription(
                "Controls state after power outage: false = on, true = restore previous state. Power-cycle twice to ignore this setting and force on",
            )
            .withCategory("config"),
    colorPowerOnBehavior: () =>
        e
            .enum("color_power_on_behavior", ea.STATE_SET, ["initial", "previous", "customized"])
            .withDescription("Power on behavior state")
            .withCategory("config"),
    powerOnBehavior: () =>
        e.enum("power_on_behavior", ea.ALL, ["off", "on", "previous"]).withDescription("Power on behavior state").withCategory("config"),
    switchMode: () =>
        e
            .enum("switch_mode", ea.STATE_SET, ["switch", "scene"])
            .withDescription("Sets the mode of the switch to act as a switch or as a scene")
            .withCategory("config"),
    switchMode2: () =>
        e
            .enum("switch_mode", ea.STATE_SET, ["switch", "curtain"])
            .withDescription("Sets the mode of the switch to act as a switch or as a curtain controller")
            .withCategory("config"),
    lightMode: () =>
        e.enum("light_mode", ea.STATE_SET, ["normal", "on", "off", "flash"]).withDescription(`'Sets the indicator mode of l1.
        Normal: Orange while off and white while on.
        On: Always white. Off: Always orange.
        Flash: Flashes white when triggered.
        Note: Orange light will turn off after light off delay, white light always stays on. Light mode updates on next state change.'`),
    // Inching can be enabled for multiple endpoints (1 to 6) but it is always controlled on endpoint 1
    // So instead of pinning the values to each endpoint, it is easier to keep the structure stand alone.
    inchingSwitch: (quantity: number) => {
        const x = e
            .composite("inching_control_set", "inching_control_set", ea.SET)
            .withDescription(
                "Device Inching function Settings. The device will automatically turn off " + "after each turn on for a specified period of time.",
            );
        for (let i = 1; i <= quantity; i++) {
            x.withFeature(
                e
                    .binary("inching_control", ea.SET, "ENABLE", "DISABLE")
                    .withDescription(`Enable/disable inching function for endpoint ${i}.`)
                    .withLabel(`Inching for Endpoint ${i}`)
                    .withProperty(`inching_control_${i}`),
            ).withFeature(
                e
                    .numeric("inching_time", ea.SET)
                    .withDescription(`Delay time for executing a inching action for endpoint ${i}.`)
                    .withLabel(`Inching time for endpoint ${i}`)
                    .withProperty(`inching_time_${i}`)
                    .withUnit("seconds")
                    .withValueMin(1)
                    .withValueMax(65535)
                    .withValueStep(1),
            );
        }
        return x;
    },
    inchingSwitch2: () =>
        e
            .composite("inching", "inching", ea.STATE_SET)
            .withDescription("Inching configuration")
            .withFeature(
                e
                    .binary("state", ea.STATE_SET, "ON", "OFF")
                    .withDescription("Whenever the device is switched ON, switch it OFF automatically after the configured delay"),
            )
            .withFeature(
                e
                    .numeric("minutes", ea.STATE_SET)
                    .withUnit("m")
                    .withValueMin(0)
                    .withValueMax(1440)
                    .withDescription("Minutes component of the delay duration"),
            )
            .withFeature(
                e
                    .numeric("seconds", ea.STATE_SET)
                    .withUnit("s")
                    .withValueMin(0)
                    .withValueMax(59)
                    .withDescription("Seconds component of the delay duration"),
            )
            .withCategory("config"),
    circuitBreakerFaults: () =>
        e
            .list("faults", ea.STATE, e.enum("fault", ea.STATE, circuitBreakerFaultList))
            .withDescription("List of current faults")
            .withCategory("diagnostic"),
    circuitBreakerStatus: () =>
        e.enum("status", ea.STATE, ["off", "consumption", "production"]).withDescription("Current operating status").withCategory("diagnostic"),
    leakageCurrent: () =>
        e
            .numeric("leakage_current", ea.STATE)
            .withUnit("mA")
            .withDescription("Measured current difference between live and neutral wires")
            .withCategory("diagnostic"),
    reclosing: () =>
        e
            .binary("reclosing", ea.STATE_SET, "ON", "OFF")
            .withCategory("config")
            .withDescription("Automatically attempt switching ON the circuit after it was turned OFF by a detected fault"),
    reclosing_delay: () =>
        e
            .numeric("reclosing_delay", ea.STATE_SET)
            .withUnit("s")
            .withValueMin(1)
            .withValueMax(99)
            .withValueStep(1)
            .withCategory("config")
            .withDescription("Time to wait after the fault is cleared, before attempting reclose"),
    reclosing_count: () =>
        e
            .numeric("reclosing_count", ea.STATE_SET)
            .withValueMin(0)
            .withValueMax(30)
            .withValueStep(1)
            .withCategory("config")
            .withDescription("Number of allowed reclosing attempts per fault"),
    energyPrepayment: () =>
        e
            .binary("prepayment", ea.STATE_SET, "ON", "OFF")
            .withDescription("Automatically switch OFF the circuit when the energy balance reaches zero")
            .withCategory("config"),
    energyBalance: () =>
        e
            .numeric("energy_balance", ea.STATE)
            .withUnit("kWh")
            .withDescription("Amount of energy allowed for consumption (Decreases when Prepayment is enabled)")
            .withCategory("diagnostic"),
    energyBalanceAdd: () =>
        e
            .numeric("energy_balance_add", ea.STATE_SET)
            .withUnit("kWh")
            .withValueMin(0)
            .withValueMax(999999)
            .withValueStep(0.01)
            .withDescription("Add an amount of energy to the balance")
            .withCategory("config"),
    energyBalanceReset: () =>
        e.enum("energy_balance_reset", ea.STATE_SET, ["RESET"]).withDescription("Set the energy balance to zero").withCategory("config"),
    energyReset: () => e.enum("energy_reset", ea.STATE_SET, ["RESET"]).withDescription("Set the energy measurements to zero").withCategory("config"),
    leakageCurrentAndTemperatureAlarm: () =>
        e
            .composite("alarm_set_1", "alarm_set_1", ea.STATE_SET)
            .withDescription("Leakage current and temperature alarms configuration")
            .withFeature(
                e
                    .binary("leakage_current_alarm", ea.STATE_SET, "ON", "OFF")
                    .withDescription("Automatically switch OFF the circuit when the leakage current is above the limit (Default ON)"),
            )
            .withFeature(
                e
                    .numeric("leakage_current_threshold", ea.STATE_SET)
                    .withUnit("mA")
                    .withValueMin(1)
                    .withValueMax(99)
                    .withValueStep(1)
                    .withDescription("Leakage current limit (Default 50mA)"),
            )
            .withFeature(
                e
                    .binary("device_temperature_alarm", ea.STATE_SET, "ON", "OFF")
                    .withDescription("Automatically switch OFF the circuit when the measured temperature exceeds the limit (Default ON)"),
            )
            .withFeature(
                e
                    .numeric("device_temperature_threshold", ea.STATE_SET)
                    .withUnit("°C")
                    .withValueMin(10)
                    .withValueMax(85)
                    .withValueStep(1)
                    .withDescription("Temperature limit (Default 80°C)"),
            )
            .withCategory("config"),
    rs485ConfigAndHighPowerAlarm: () =>
        e
            .composite("alarm_set_1", "alarm_set_1", ea.STATE_SET)
            .withDescription("Configuration for RS485 wired communication (if supported by device) and high power alarm")
            .withFeature(e.binary("rs485_baud_rate_enabled", ea.STATE_SET, "ON", "OFF").withLabel("RS485 baud rate"))
            .withFeature(e.enum("rs485_baud_rate", ea.STATE_SET, [2400, 4800, 9600, 19200, 38400]).withLabel("RS485 baud rate"))
            .withFeature(e.binary("rs485_address_enabled", ea.STATE_SET, "ON", "OFF").withLabel("RS485 address"))
            .withFeature(e.numeric("rs485_address", ea.STATE_SET).withValueMin(1).withValueMax(100).withValueStep(1).withLabel("RS485 address"))
            .withFeature(e.binary("rs485_data_format_enabled", ea.STATE_SET, "ON", "OFF").withLabel("RS485 data format"))
            .withFeature(e.enum("rs485_data_format", ea.STATE_SET, ["N81", "E81", "O81", "N82"]).withLabel("RS485 data format"))
            .withFeature(
                e
                    .binary("high_power_alarm", ea.STATE_SET, "ON", "OFF")
                    .withDescription("Trigger alarm when power draw exceeds the limit (Default OFF)"),
            )
            .withFeature(
                e
                    .numeric("high_power_threshold", ea.STATE_SET)
                    .withValueMin(0)
                    .withValueMax(65535)
                    .withValueStep(1)
                    .withUnit("kW")
                    .withDescription("Power limit (Default 25 kW)"),
            )
            .withCategory("config"),
    currentAndVoltageAlarm: () =>
        e
            .composite("alarm_set_2", "alarm_set_2", ea.STATE_SET)
            .withDescription("Current and voltage alarms configuration")
            .withFeature(
                e
                    .binary("over_current_alarm", ea.STATE_SET, "ON", "OFF")
                    .withDescription("Automatically switch OFF the circuit when the circuit draws more current than the limit (Default ON)"),
            )
            .withFeature(
                e
                    .numeric("over_current_threshold", ea.STATE_SET)
                    .withUnit("A")
                    .withValueMin(1.0)
                    .withValueMax(80.0)
                    .withValueStep(0.1)
                    .withDescription("Current upper limit (Default 63A)"),
            )
            .withFeature(
                e
                    .binary("over_voltage_alarm", ea.STATE_SET, "ON", "OFF")
                    .withDescription("Automatically switch OFF the circuit when the voltage is above the limit (Default ON)"),
            )
            .withFeature(
                e
                    .numeric("over_voltage_threshold", ea.STATE_SET)
                    .withUnit("V")
                    .withValueMin(120)
                    .withValueMax(300)
                    .withValueStep(1)
                    .withDescription("Voltage upper limit (Default 275V)"),
            )
            .withFeature(
                e
                    .binary("under_voltage_alarm", ea.STATE_SET, "ON", "OFF")
                    .withDescription("Automatically switch OFF the circuit when the voltage is below the limit (Default ON)"),
            )
            .withFeature(
                e
                    .numeric("under_voltage_threshold", ea.STATE_SET)
                    .withUnit("V")
                    .withValueMin(80)
                    .withValueMax(210)
                    .withValueStep(1)
                    .withDescription("Voltage lower limit (Default 175V)"),
            )
            .withCategory("config"),
    alarmSet2: () =>
        e
            .composite("alarm_set_2", "alarm_set_2", ea.STATE_SET)
            .withDescription("Configuration for alarms and reporting frequency")
            .withFeature(
                e
                    .binary("over_current_alarm", ea.STATE_SET, "ON", "OFF")
                    .withDescription("Trigger alarm when current is higher than the limit (Default OFF)"),
            )
            .withFeature(
                e
                    .numeric("over_current_threshold", ea.STATE_SET)
                    .withUnit("A")
                    .withValueMin(0)
                    .withValueMax(65535)
                    .withValueStep(1)
                    .withDescription("Current upper limit (Default 100A)"),
            )
            .withFeature(
                e
                    .binary("over_voltage_alarm", ea.STATE_SET, "ON", "OFF")
                    .withDescription("Trigger alarm when the voltage is above the limit (Default ON)"),
            )
            .withFeature(
                e
                    .numeric("over_voltage_threshold", ea.STATE_SET)
                    .withUnit("V")
                    .withValueMin(0)
                    .withValueMax(65535)
                    .withValueStep(1)
                    .withDescription("Voltage upper limit (Default 253V)"),
            )
            .withFeature(
                e
                    .binary("under_voltage_alarm", ea.STATE_SET, "ON", "OFF")
                    .withDescription("Trigger alarm when the voltage is below the limit (Default OFF)"),
            )
            .withFeature(
                e
                    .numeric("under_voltage_threshold", ea.STATE_SET)
                    .withUnit("V")
                    .withValueMin(0)
                    .withValueMax(65535)
                    .withValueStep(1)
                    .withDescription("Voltage lower limit (Default 180V)"),
            )
            .withFeature(
                e
                    .binary("unbalanced_load_alarm", ea.STATE_SET, "ON", "OFF")
                    .withDescription("Trigger alarm when power factor is below the limit (Default 15%)"),
            )
            .withFeature(
                e
                    .numeric("unbalanced_load_threshold", ea.STATE_SET)
                    .withUnit("%")
                    .withValueMin(0)
                    .withValueMax(100)
                    .withValueStep(1)
                    .withDescription("Power factor lower limit (Default 15%)"),
            )
            .withFeature(
                e.binary("phase_loss_alarm", ea.STATE_SET, "ON", "OFF").withDescription("Trigger alarm when one phase is unavailable (Default OFF)"),
            )
            .withFeature(
                e
                    .binary("negative_active_power_alarm", ea.STATE_SET, "ON", "OFF")
                    .withDescription("Trigger alarm when the active power is negative (Default ON)"),
            )
            .withFeature(e.binary("custom_data_reporting_interval", ea.STATE_SET, "ON", "OFF"))
            .withFeature(
                e
                    .numeric("data_reporting_interval", ea.STATE_SET)
                    .withUnit("s")
                    .withValueMin(5)
                    .withValueMax(600)
                    .withValueStep(0.5)
                    .withDescription("How often the device should report measurements (Default 5s)"),
            )
            .withCategory("config"),
    overCurrentThresholdTime: () =>
        e
            .numeric("over_current_threshold_time", ea.STATE_SET)
            .withUnit("s")
            .withValueMin(0)
            .withValueMax(999)
            .withValueStep(1)
            .withDescription("Time overcurrent is allowed before the circuit is switched OFF (Default 0s)")
            .withCategory("config"),
    lostFlowAlarm: () =>
        e
            .composite("alarm_set_3", "alarm_set_3", ea.STATE_SET)
            .withDescription("Lost flow alarm configuration")
            .withFeature(e.binary("lost_flow_alarm", ea.STATE_SET, "ON", "OFF").withDescription("Unknown"))
            .withFeature(
                e
                    .numeric("lost_flow_threshold", ea.STATE_SET)
                    .withUnit("A")
                    .withValueMin(1.0)
                    .withValueMax(100.0)
                    .withValueStep(0.1)
                    .withDescription("Unknown"),
            )
            .withCategory("config"),
    lostFlowThresholdTime: () =>
        e
            .numeric("lost_flow_threshold_time", ea.STATE_SET)
            .withUnit("s")
            .withValueMin(0)
            .withValueMax(999)
            .withValueStep(1)
            .withDescription("Unknown (Default 0s)")
            .withCategory("config"),
    liquidLevelPercent: () => e.numeric("liquid_level_percent", ea.STATE).withUnit("%").withDescription("Liquid level ratio"),
    liquidDepth: () => e.numeric("liquid_depth", ea.STATE).withUnit("m").withDescription("Liquid depth"),
    liquidDepthMax: () =>
        e
            .numeric("liquid_depth_max", ea.STATE_SET)
            .withUnit("m")
            .withDescription("Distance from sensor to liquid surface")
            .withValueMin(0.1)
            .withValueMax(5)
            .withValueStep(0.01)
            .withCategory("config"),
    liquidInstallationHeight: () =>
        e
            .numeric("installation_height", ea.STATE_SET)
            .withUnit("m")
            .withDescription("Distance from sensor to bottom of the tank")
            .withValueMin(0.1)
            .withValueMax(5)
            .withValueStep(0.01)
            .withCategory("config"),
    liquidMinimalPercent: () =>
        e
            .numeric("min_set", ea.STATE_SET)
            .withUnit("%")
            .withDescription("Liquid minimum percentage")
            .withValueMin(0)
            .withValueMax(100)
            .withValueStep(1)
            .withCategory("config"),
    liquidMaximalPercent: () =>
        e
            .numeric("max_set", ea.STATE_SET)
            .withUnit("%")
            .withDescription("Liquid maximum percentage")
            .withValueMin(0)
            .withValueMax(100)
            .withValueStep(1)
            .withCategory("config"),
    liquidState: () => e.enum("liquid_state", ea.STATE, ["low", "normal", "high"]).withDescription("Liquid level status"),
    powerSupplyVoltage: () => e.numeric("voltage", ea.STATE).withUnit("V").withDescription("Power supply voltage").withCategory("diagnostic"),
    relaySwitch: () => e.binary("relay_switch", ea.STATE_SET, "ON", "OFF").withCategory("config"),
    pumpMode: () => e.enum("pump_mode", ea.STATE_SET, ["supply", "drainage"]).withCategory("config"),
    autoPumpControl: () => e.enum("pump_control", ea.STATE_SET, ["auto", "manual"]).withCategory("config"),
    version: () => e.text("version", ea.STATE).withCategory("diagnostic"),
    alarmDuration: () =>
        e.numeric("alarm_duration", ea.STATE_SET).withUnit("min").withValueMin(1).withValueMax(60).withValueStep(1).withCategory("config"),
    coverPosition: () => e.cover_position().setAccess("position", ea.STATE_SET),
    motorState: () =>
        e
            .enum("motor_state", ea.STATE, ["opening", "closing", "stopped"])
            .withDescription("Current motor movement status")
            .withCategory("diagnostic"),
    motorDirection: () =>
        e.enum("motor_direction", ea.STATE_SET, ["normal", "reversed"]).withDescription("Motor rotation direction").withCategory("config"),
    motorDirectionSide: () => e.enum("motor_direction", ea.STATE_SET, ["left", "right"]).withDescription("Motor side").withCategory("config"),
    slowMode: () =>
        e.binary("slow_mode", ea.STATE_SET, "ON", "OFF").withDescription("Operate the motor slower and quieter than normal").withCategory("config"),
    coverType: () =>
        e
            .enum("cover_type", ea.STATE_SET, ["roman_pole", "roller_blind", "canopy_curtain", "roman_blind", "honeycomb_curtain"])
            .withDescription("Type of window covers installed")
            .withCategory("config"),
    favoritePosition: () =>
        e
            .numeric("favorite_position", ea.STATE_SET)
            .withUnit("%")
            .withValueMin(0)
            .withValueMax(100)
            .withValueStep(1)
            .withDescription("Store the preferred cover position")
            .withCategory("config"),
    coverLimit: () =>
        e
            .enum("cover_limit", ea.STATE_SET, ["set_up", "set_down", "delete_up", "delete_down", "delete_both"])
            .withDescription("Set current position as the limit position")
            .withCategory("config"),
    clickControl: () => e.enum("click_control", ea.STATE_SET, ["up", "down"]).withDescription("Step control"),
};

export {tuyaExposes as exposes};

const tuyaOptions = {
    dataQueryInterval: (defaultSeconds = 0) =>
        new exposes.Numeric("data_query_interval", ea.SET)
            .withUnit("s")
            .withValueMax(20 * 24 * 60 * 60)
            .withDescription(
                `Interval between Tuya datapoint queries (useful if your device does not automatically report data). Set to 0 or a negative value to disable polling. Default for this device: ${defaultSeconds}`,
            ),
    timeStart: (defaultOption: string) =>
        e
            .enum("time_start", ea.SET, ["1970", "2000", "off"])
            .withDescription(
                `Reply to Tuya-specific time synchronization requests: "1970" - Reply with seconds since 1970/01/01 (recommended, should stop the device from asking), "2000" - Reply with seconds since 2000/01/01 (use if the weekday is wrong with 1970), "off" - Don't reply (use if replying causes too much traffic). Default for this device: "${defaultOption}"`,
            ),
};

export {tuyaOptions as options};

export const skip = {
    // Prevent state from being published when already ON and brightness is also published.
    // This prevents 100% -> X% brightness jumps when the switch is already on
    // https://github.com/Koenkk/zigbee2mqtt/issues/13800#issuecomment-1263592783
    stateOnAndBrightnessPresent: (meta: Tz.Meta) => {
        if (Array.isArray(meta.mapped)) throw new Error("Not supported");
        const convertedKey = meta.mapped.meta.multiEndpoint && meta.endpoint_name ? `state_${meta.endpoint_name}` : "state";
        return meta.message.brightness != null && meta.state[convertedKey] === meta.message.state;
    },
};

export const configureMagicPacket = async (device: Zh.Device, coordinatorEndpoint: Zh.Endpoint) => {
    await utils.ignoreUnsupportedAttribute(async () => {
        await device.endpoints[0].read("genBasic", ["manufacturerName", "zclVersion", "appVersion", "modelId", "powerSource", 0xfffe]);
    }, "Tuya configureMagicPacket");
};

export const configureQuery = async (device: Zh.Device, coordinatorEndpoint: Zh.Endpoint) => {
    // Required to get the device to start reporting
    await device.getEndpoint(1).command("manuSpecificTuya", "dataQuery", {});
};

export const configureBindBasic = async (device: Zh.Device, coordinatorEndpoint: Zh.Endpoint) => {
    await device.getEndpoint(1).bind("genBasic", coordinatorEndpoint);
};

export const fingerprint = (modelID: string, manufacturerNames: string[]) => {
    return manufacturerNames.map((manufacturerName) => {
        return {modelID, manufacturerName};
    });
};

export const whitelabel = (vendor: string, model: string, description: string, manufacturerNames: string[]) => {
    const fingerprint = manufacturerNames.map((manufacturerName) => {
        return {manufacturerName};
    });
    return {vendor, model, description, fingerprint};
};

function parseThresholds(buffer: Buffer, definitions: Record<number, {enabled: string; value?: string}>): Record<string, string | number> {
    const onOffLookup: Record<number, "OFF" | "ON"> = {0: "OFF", 1: "ON"};
    const result: Record<string, string | number> = {};

    for (let i = 0; i < buffer.length; i += 4) {
        const id = buffer[i];
        const definition = definitions[id];

        if (!definition) {
            continue;
        }

        result[definition.enabled] = onOffLookup[buffer[i + 1]];
        if (definition.value) result[definition.value] = buffer.readUInt16BE(i + 2);
    }

    return result;
}

function encodeThresholds(
    values: Record<string, string | number>,
    currentState: Record<string, string | number>,
    definitions: Record<number, {enabled: string; value?: string}>,
): number[] {
    const onOffLookup = {OFF: 0, ON: 1};
    const result: number[] = [];

    for (const [id, definition] of Object.entries(definitions)) {
        const enabled = values[definition.enabled] ?? currentState[definition.enabled];
        const value = !definition.value ? 0 : (values[definition.value] ?? currentState[definition.value]);

        if (enabled === undefined || value === undefined) {
            continue;
        }

        const buf = Buffer.alloc(4);
        buf.writeUInt8(Number(id), 0);
        buf.writeUInt8(utils.getFromLookup(enabled, onOffLookup), 1);
        buf.writeUInt16BE(Number(value), 2);

        result.push(...buf);
    }

    return result;
}

const alarmSet1ThresholdDefinitions = {
    4: {
        enabled: "leakage_current_alarm",
        value: "leakage_current_threshold",
    },
    5: {
        enabled: "device_temperature_alarm",
        value: "device_temperature_threshold",
    },
} as const;

const alarmSet1BThresholdDefinitions = {
    3: {
        enabled: "rs485_baud_rate_enabled",
        value: "rs485_baud_rate",
    },
    4: {
        enabled: "rs485_address_enabled",
        value: "rs485_address",
    },
    5: {
        enabled: "rs485_data_format_enabled",
        value: "rs485_data_format",
    },
    7: {
        enabled: "high_power_alarm",
        value: "high_power_threshold",
    },
} as const;

const alarmSet2ThresholdDefinitions = {
    1: {
        enabled: "over_current_alarm",
        value: "over_current_threshold",
    },
    2: {
        enabled: "unbalanced_load_alarm",
        value: "unbalanced_load_threshold",
    },
    3: {
        enabled: "over_voltage_alarm",
        value: "over_voltage_threshold",
    },
    4: {
        enabled: "under_voltage_alarm",
        value: "under_voltage_threshold",
    },
    5: {
        enabled: "phase_loss_alarm",
    },
    7: {
        enabled: "negative_active_power_alarm",
    },
    8: {
        enabled: "custom_data_reporting_interval",
        value: "data_reporting_interval",
    },
    9: {
        enabled: "device_locating",
        value: "device_locating_threshold",
    },
} as const;

const alarmSet3ThresholdDefinitions = {
    3: {
        enabled: "lost_flow_alarm",
        value: "lost_flow_threshold",
    },
} as const;

class Base {
    value: number;

    constructor(value: number) {
        this.value = value;
    }

    valueOf() {
        return this.value;
    }
}

export class Enum extends Base {}
const enumConstructor = (value: number) => new Enum(value);

export {enumConstructor as enum};

export const BacklightColorEnum = {
    red: enumConstructor(0),
    blue: enumConstructor(1),
    green: enumConstructor(2),
    white: enumConstructor(3),
    yellow: enumConstructor(4),
    magenta: enumConstructor(5),
    cyan: enumConstructor(6),
    warm_white: enumConstructor(7),
} as const;

export class Bitmap extends Base {}

type LookupMap = {[s: string]: number | boolean | Enum | string};
export const valueConverterBasic = {
    lookup: (map: LookupMap | ((options: KeyValue, device: Zh.Device) => LookupMap), fallbackValue?: number | boolean | KeyValue | string | null) => {
        return {
            to: (v: string, meta: Tz.Meta) => utils.getFromLookup(v, typeof map === "function" ? map(meta.options, meta.device) : map),
            from: (v: number, _meta: Fz.Meta, options: KeyValue) => {
                const m = typeof map === "function" ? map(options, _meta.device) : map;
                const value = Object.entries(m).find((i) => i[1].valueOf() === v);
                if (!value) {
                    if (fallbackValue !== undefined) return fallbackValue;
                    throw new Error(`Value '${v}' is not allowed, expected one of ${Object.values(m).map((i) => i.valueOf())}`);
                }
                return value[0];
            },
        };
    },
    scale: (min1: number, max1: number, min2: number, max2: number) => {
        return {
            to: (v: number) => utils.mapNumberRange(v, min1, max1, min2, max2),
            from: (v: number) => utils.mapNumberRange(v, min2, max2, min1, max1),
        };
    },
    raw: () => {
        return {to: (v: string | number | boolean) => v, from: (v: string | number | boolean) => v};
    },
    divideBy: (value: number) => {
        return {to: (v: number) => Math.round(v * value), from: (v: number) => v / value};
    },
    multiplyBy: (value: number) => {
        return {to: (v: number) => v / value, from: (v: number) => v * value};
    },
    divideByFromOnly: (value: number) => {
        return {to: (v: number) => v, from: (v: number) => v / value};
    },
    divideByWithLimits: (value: number, min: number, max: number) => {
        return {
            to: (v: number) => Math.round(v > max ? max * value : v < min ? min * value : v * value),
            from: (v: number) => (v / value > max ? max : Math.max(v / value, min)),
        };
    },
    twosComplementWithBitsizeScaled: (bits: number, scale = 1) => {
        const overflow: number = 2 ** bits;
        const limit: number = 2 ** (bits - 1);
        return {
            to: (v: number) => {
                // Apply scale to logical value.
                const scaled = Math.round(v * scale);

                // Convert to 2's complement [raw] representation.
                return scaled < 0 ? scaled + overflow : scaled;
            },
            from: (v: number) => {
                // Convert from 2's complement [raw] representation.
                const signed = v >= limit ? v - overflow : v;

                // Apply scale to compute logical value.
                return signed / scale;
            },
        };
    },
    trueFalse: (valueTrue: number | Enum) => {
        return {from: (v: number) => v === valueTrue.valueOf()};
    },
    // Raw datapoint made of 4-byte blocks: [alarm code, breaker on/off, value high byte, value low byte].
    // Exposes `<name>_breaker` (ON/OFF) and `<name>_threshold` for each alarm.
    // Writes always send the full buffer (all alarms, in the given order), merging the current state
    // with the message; some devices corrupt the other blocks when only the changed block is sent.
    thresholdBlocks: (alarms: [code: number, name: string][]) => {
        const onOff: Record<string, number> = {OFF: 0, ON: 1};
        return {
            from: (v: string) => {
                const data = Buffer.from(v, "base64");
                const result: KeyValue = {};
                for (let i = 0; i + 3 < data.length; i += 4) {
                    const alarm = alarms.find(([code]) => code === data[i]);
                    if (alarm) {
                        result[`${alarm[1]}_breaker`] = data[i + 1] === 1 ? "ON" : "OFF";
                        result[`${alarm[1]}_threshold`] = (data[i + 2] << 8) | data[i + 3];
                    }
                }
                return result;
            },
            to: (v: unknown, meta: Tz.Meta) => {
                const values: KeyValue = {...meta.state, ...meta.message};
                const payload: number[] = [];
                for (const [code, name] of alarms) {
                    const breaker = utils.getFromLookup(values[`${name}_breaker`], onOff);
                    const threshold = utils.toNumber(values[`${name}_threshold`], `${name}_threshold`);
                    payload.push(code, breaker, (threshold >> 8) & 0xff, threshold & 0xff);
                }
                return payload;
            },
        };
    },
};

export const valueConverter = {
    trueFalse0: valueConverterBasic.trueFalse(0),
    trueFalse1: valueConverterBasic.trueFalse(1),
    trueFalseInvert: {
        to: (v: boolean) => !v,
        from: (v: boolean) => !v,
    },
    trueFalseEnum0: valueConverterBasic.trueFalse(new Enum(0)),
    trueFalseEnum1: valueConverterBasic.trueFalse(new Enum(1)),
    onOff: valueConverterBasic.lookup({ON: true, OFF: false}),
    onOffEnumOn1: valueConverterBasic.lookup({ON: new Enum(1), OFF: new Enum(0)}),
    onOffEnumOn0: valueConverterBasic.lookup({ON: new Enum(0), OFF: new Enum(1)}),
    powerOnBehavior: valueConverterBasic.lookup({off: 0, on: 1, previous: 2}),
    powerOnBehaviorEnum: valueConverterBasic.lookup({off: new Enum(0), on: new Enum(1), previous: new Enum(2)}),
    switchType: valueConverterBasic.lookup({momentary: new Enum(0), toggle: new Enum(1), state: new Enum(2)}),
    switchTypeCurtain: valueConverterBasic.lookup({
        "flip-switch": new Enum(0),
        "sync-switch": new Enum(1),
        "button-switch": new Enum(2),
        "button2-switch": new Enum(3),
    }),
    switchTypeButton: valueConverterBasic.lookup({
        release: new Enum(0),
        press: new Enum(1),
    }),
    switchType2: valueConverterBasic.lookup({toggle: new Enum(0), state: new Enum(1), momentary: new Enum(2)}),
    backlightModeOffNormalInverted: valueConverterBasic.lookup({off: new Enum(0), normal: new Enum(1), inverted: new Enum(2)}),
    backlightModeOffLowMediumHigh: valueConverterBasic.lookup({off: new Enum(0), low: new Enum(1), medium: new Enum(2), high: new Enum(3)}),
    lightType: valueConverterBasic.lookup({led: 0, incandescent: 1, halogen: 2}),
    countdown: valueConverterBasic.raw(),
    scale0_254to0_1000: valueConverterBasic.scale(0, 254, 0, 1000),
    scale0_1to0_1000: valueConverterBasic.scale(0, 1, 0, 1000),
    temperatureUnit: valueConverterBasic.lookup({celsius: 0, fahrenheit: 1}),
    temperatureUnitEnum: valueConverterBasic.lookup({celsius: new Enum(0), fahrenheit: new Enum(1)}),
    batteryState: valueConverterBasic.lookup({low: 0, medium: 1, high: 2}),
    divideBy2: valueConverterBasic.divideBy(2),
    divideBy10: valueConverterBasic.divideBy(10),
    divideBy100: valueConverterBasic.divideBy(100),
    divideBy1000: valueConverterBasic.divideBy(1000),
    multiplyBy10: valueConverterBasic.multiplyBy(10),
    divideBy10FromOnly: valueConverterBasic.divideByFromOnly(10),
    twosComplement8Bit: valueConverterBasic.twosComplementWithBitsizeScaled(8),
    twosComplement8BitScaled10x: valueConverterBasic.twosComplementWithBitsizeScaled(8, 10),
    switchMode: valueConverterBasic.lookup({switch: new Enum(0), scene: new Enum(1)}),
    switchMode2: valueConverterBasic.lookup({switch: new Enum(0), curtain: new Enum(1)}),
    lightMode: valueConverterBasic.lookup({normal: new Enum(0), on: new Enum(1), off: new Enum(2), flash: new Enum(3)}),
    raw: valueConverterBasic.raw(),
    fault: {from: (v: Bitmap) => !!v},
    level: valueConverterBasic.lookup({low: new Enum(1), normal: new Enum(0), high: new Enum(2)}),
    pumpMode: valueConverterBasic.lookup({supply: true, drainage: false}),
    pumpControl: valueConverterBasic.lookup({auto: true, manual: false}),
    alarmMode: valueConverterBasic.lookup({arm: new Enum(0), silent: new Enum(1), disarm: new Enum(2)}),
    alarmStatus: valueConverterBasic.lookup({normal: new Enum(0), alarm: new Enum(1)}),
    sensitivity: valueConverterBasic.lookup({low: new Enum(0), middle: new Enum(1), high: new Enum(2)}),
    dismiss: {
        to: (v: string) => {
            if (v === "DISMISS") return new Enum(0);
        },
        from: () => {
            return "idle";
        },
    },
    localTemperatureCalibration: {
        from: (value: number) => (value > 4000 ? value - 4096 : value),
        to: (value: number) => (value < 0 ? 4096 + value : value),
    },
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    localTemperatureCalibration_256: {
        from: (value: number) => (value > 200 ? value - 256 : value),
        to: (value: number) => (value < 0 ? 256 + value : value),
    },
    refresh: {
        to: (v: string) => {
            return v === "refresh";
        },
        from: () => {
            return "idle";
        },
    },
    waterConsumption: {
        from: (v: string) => {
            const buf = Buffer.isBuffer(v) ? v : Buffer.from(v || []);
            if (buf.length >= 8) {
                const value = (buf.readUInt8(4) << 24) + (buf.readUInt8(5) << 16) + (buf.readUInt8(6) << 8) + buf.readUInt8(7);
                return value / 1000;
            }
            return 0;
        },
    },
    fertility: valueConverterBasic.lookup({
        normal: new Enum(0),
        lower: new Enum(1),
        low: new Enum(2),
        middle: new Enum(3),
        high: new Enum(4),
        higher: new Enum(5),
    }),
    temperature_humidity_alarm: valueConverterBasic.lookup({
        lower_alarm: new Enum(0),
        upper_alarm: new Enum(1),
        cancel: new Enum(2),
    }),
    setLimit: {
        to: (v: number) => {
            if (!v) throw new Error("Limit cannot be unset, use factory_reset");
            return v;
        },
        from: (v: number) => v,
    },
    coverPosition: {
        to: (v: number, meta: Tz.Meta) => {
            return meta.options.invert_cover ? 100 - v : v;
        },
        from: (v: number, meta: Fz.Meta, options: KeyValue, publish: Publish) => {
            const position = options.invert_cover ? 100 - v : v;
            publish({state: position === 0 ? "CLOSE" : "OPEN"});
            return position;
        },
    },
    coverPositionInverted: {
        to: (v: number, meta: Tz.Meta) => {
            return meta.options.invert_cover ? v : 100 - v;
        },
        from: (v: number, meta: Fz.Meta, options: KeyValue, publish: Publish) => {
            const position = options.invert_cover ? v : 100 - v;
            publish({state: position === 0 ? "CLOSE" : "OPEN"});
            return position;
        },
    },
    coverAction: valueConverterBasic.lookup({OPEN: new Enum(0), STOP: new Enum(1), CLOSE: new Enum(2), CONTINUE: new Enum(3)}),
    motorState: valueConverterBasic.lookup({opening: new Enum(0), closing: new Enum(1), stopped: new Enum(2)}),
    tubularMotorDirection: (() => {
        const converter = valueConverterBasic.lookup({
            normal: new Enum(0),
            reversed: new Enum(1),
        });

        return {
            from: (v: number | string, meta: Fz.Meta, options: KeyValue) => {
                if (typeof v === "number") {
                    return converter.from(v, meta, options);
                }
                // https://github.com/Koenkk/zigbee-herdsman-converters/pull/13191
                // occasionally reports string instead of enum??
                return v === "back" ? "reversed" : "normal";
            },
            to: converter.to,
        };
    })(),
    motorDirectionSide: valueConverterBasic.lookup({left: new Enum(0), right: new Enum(1)}),
    coverType: valueConverterBasic.lookup({
        roman_pole: new Enum(0),
        roller_blind: new Enum(1),
        canopy_curtain: new Enum(2),
        roman_blind: new Enum(3),
        honeycomb_curtain: new Enum(4),
    }),
    coverLimit: valueConverterBasic.lookup({
        set_up: new Enum(0),
        set_down: new Enum(1),
        delete_up: new Enum(2),
        delete_down: new Enum(3),
        delete_both: new Enum(4),
    }),
    clickControl: valueConverterBasic.lookup({up: new Enum(0), down: new Enum(1)}),
    plus1: {
        from: (v: number) => v + 1,
        to: (v: number) => v - 1,
    },
    static: (value: string | number) => {
        return {
            from: (v: string | number) => {
                return value;
            },
        };
    },
    phaseVariant1: {
        from: (v: string) => {
            const buffer = Buffer.from(v, "base64");
            return {voltage: (buffer[14] | (buffer[13] << 8)) / 10, current: (buffer[12] | (buffer[11] << 8)) / 1000};
        },
    },
    phaseVariant2: {
        from: (v: string) => {
            const buf = Buffer.from(v, "base64");
            return {voltage: (buf[1] | (buf[0] << 8)) / 10, current: (buf[4] | (buf[3] << 8)) / 1000, power: buf[7] | (buf[6] << 8)};
        },
    },
    phaseVariant2WithPhase: (phase: string) => {
        // Payload is 8 bytes: voltage (2), current (3), power (3), same layout as
        // phaseVariant3/phaseVariant4. Reading only the low 2 bytes of current and
        // power made the current wrap above 65.536 A.
        //
        // Negative power (e.g. export or a reversed clamp) is not two's complement: the
        // device reports it as NEGATIVE_POWER_OFFSET - |power|. This is the 24 bit
        // truncation of the 0x1999999a offset seen on the 32 bit total power in #18603,
        // and 0x999a (used before) is its low 16 bits.
        // Captured on _TZE200_nslr42tt: [9,38,0,0,146,153,153,134] -> 0x999986 -> -20 W
        // https://github.com/Koenkk/zigbee2mqtt/issues/18603#issuecomment-2267514694
        // https://github.com/Koenkk/zigbee2mqtt/issues/32995
        //
        // Other _TZE200_nslr42tt units send negative power as plain 24 bit two's
        // complement instead: [9,38,0,0,29,255,255,247] -> 0xfffff7 -> -9 W.
        // The two negative ranges do not overlap, so both can be decoded:
        //   0x000000..0x7fffff  positive
        //   0x800000..0x99999a  offset encoding, -1.67 MW..0 W
        //   0x99999b..0xffffff  two's complement, about -6.7 MW..-1 W
        const NEGATIVE_POWER_OFFSET = 0x99999a;
        const NEGATIVE_POWER_THRESHOLD = 0x800000;
        const TWOS_COMPLEMENT_MODULUS = 0x1000000;
        return {
            from: (v: string) => {
                const buf = Buffer.from(v, "base64");
                let power = buf[7] | (buf[6] << 8) | (buf[5] << 16);
                if (power > NEGATIVE_POWER_OFFSET) {
                    power -= TWOS_COMPLEMENT_MODULUS;
                } else if (power >= NEGATIVE_POWER_THRESHOLD) {
                    power -= NEGATIVE_POWER_OFFSET;
                }

                return {
                    [`voltage_${phase}`]: (buf[1] | (buf[0] << 8)) / 10,
                    [`current_${phase}`]: (buf[4] | (buf[3] << 8) | (buf[2] << 16)) / 1000,
                    [`power_${phase}`]: power,
                };
            },
        };
    },
    phaseVariant3: {
        from: (v: string) => {
            const buf = Buffer.from(v, "base64");
            return {
                voltage: ((buf[0] << 8) | buf[1]) / 10,
                current: ((buf[2] << 16) | (buf[3] << 8) | buf[4]) / 1000,
                power: (buf[5] << 16) | (buf[6] << 8) | buf[7],
            };
        },
    },
    phaseVariant4: {
        from: (v: Buffer) => {
            return {
                voltage: v.readUint16BE(0) / 10,
                current: ((v.readUint8(2) << 16) + (v.readUint8(3) << 8) + v.readUint8(4)) / 1000,
                power: (v.readUint8(5) << 16) + (v.readUint8(6) << 8) + v.readUint8(7),
            };
        },
    },
    phaseVariant5: {
        from: (v: string | Buffer) => {
            const buf = Buffer.isBuffer(v) ? v : Buffer.from(v, "base64");
            return {
                voltage: ((buf[2] << 8) | buf[3]) / 10,
                current: ((buf[5] << 8) | buf[6]) / 1000,
                power: (buf[8] << 8) | buf[9],
            };
        },
    },
    onOffWithZeros: {
        to: (v: string) => {
            if (v === "OFF") return false;
            if (v === "ON") return true;
        },
        from: (v: boolean, meta: Fz.Meta, options: KeyValue, publish: Publish) => {
            let result = "ON";
            if (!v) {
                // device is slow to report, we can assume zero values when off
                publish({status: "off", current: 0, power: 0});
                result = "OFF";
            }
            // setting/changing the state resets the countdown, but device doesn't report it
            if (meta.state.state !== result) publish({countdown: 0});
            return result;
        },
    },
    onOffFingerbot: {
        to: (v: string) => {
            if (v === "OFF") return false;
            if (v === "ON") return true;
        },
        from: (v: boolean, meta: Fz.Meta, options: KeyValue, publish: Publish) => {
            publish({switch_states: "idle"});

            if (v) return "ON";
            return "OFF";
        },
    },
    power: {
        from: (v: number) => {
            // Support negative readings
            // https://github.com/Koenkk/zigbee2mqtt/issues/18603
            return v > 0x0fffffff ? (0x1999999c - v) * -1 : v;
        },
    },
    threshold: {
        from: (v: string) => {
            const buffer = Buffer.from(v, "base64");
            const stateLookup: KeyValue = {0: "not_set", 1: "over_current_threshold", 3: "over_voltage_threshold"};
            const protectionLookup: KeyValue = {0: "OFF", 1: "ON"};
            return {
                threshold_1_protection: protectionLookup[buffer[1]],
                threshold_1: stateLookup[buffer[0]],
                threshold_1_value: buffer[3] | (buffer[2] << 8),
                threshold_2_protection: protectionLookup[buffer[5]],
                threshold_2: stateLookup[buffer[4]],
                threshold_2_value: buffer[7] | (buffer[6] << 8),
            };
        },
    },
    threshold_2: {
        to: async (v: number, meta: Tz.Meta) => {
            const entity = meta.device.endpoints[0];
            const onOffLookup = {on: 1, off: 0};
            const sendCommand = utils.getMetaValue(entity, meta.mapped, "tuyaSendCommand", undefined, "dataRequest");

            if (meta.message.overload_breaker) {
                const threshold = meta.state.overload_threshold;
                const buf = Buffer.from([
                    3,
                    utils.getFromLookup(meta.message.overload_breaker, onOffLookup),
                    0,
                    utils.toNumber(threshold, "overload_threshold"),
                ]);
                await sendDataPointRaw(entity, 17, buf, sendCommand, 1);
            } else if (meta.message.overload_threshold) {
                const state = meta.state.overload_breaker;
                const buf = Buffer.from([
                    3,
                    utils.getFromLookup(state, onOffLookup),
                    0,
                    utils.toNumber(meta.message.overload_threshold, "overload_threshold"),
                ]);
                await sendDataPointRaw(entity, 17, buf, sendCommand, 1);
            } else if (meta.message.leakage_threshold) {
                const state = meta.state.leakage_breaker;
                const buf = Buffer.alloc(8);
                buf.writeUInt8(4, 4);
                buf.writeUInt8(utils.getFromLookup(state, onOffLookup), 5);
                buf.writeUInt16BE(utils.toNumber(meta.message.leakage_threshold, "leakage_threshold"), 6);
                await sendDataPointRaw(entity, 17, buf, sendCommand, 1);
            } else if (meta.message.leakage_breaker) {
                const threshold = meta.state.leakage_threshold;
                const buf = Buffer.alloc(8);
                buf.writeUInt8(4, 4);
                buf.writeUInt8(utils.getFromLookup(meta.message.leakage_breaker, onOffLookup), 5);
                buf.writeUInt16BE(utils.toNumber(threshold, "leakage_threshold"), 6);
                await sendDataPointRaw(entity, 17, buf, sendCommand, 1);
            } else if (meta.message.high_temperature_threshold) {
                const state = meta.state.high_temperature_breaker;
                const buf = Buffer.alloc(12);
                buf.writeUInt8(5, 8);
                buf.writeUInt8(utils.getFromLookup(state, onOffLookup), 9);
                buf.writeUInt16BE(utils.toNumber(meta.message.high_temperature_threshold, "high_temperature_threshold"), 10);
                await sendDataPointRaw(entity, 17, buf, sendCommand, 1);
            } else if (meta.message.high_temperature_breaker) {
                const threshold = meta.state.high_temperature_threshold;
                const buf = Buffer.alloc(12);
                buf.writeUInt8(5, 8);
                buf.writeUInt8(utils.getFromLookup(meta.message.high_temperature_breaker, onOffLookup), 9);
                buf.writeUInt16BE(utils.toNumber(threshold, "high_temperature_threshold"), 10);
                await sendDataPointRaw(entity, 17, buf, sendCommand, 1);
            }
        },
        from: (v: string) => {
            const data = Buffer.from(v, "base64");
            const result: KeyValue = {};
            const lookup: KeyValue = {0: "OFF", 1: "ON"};
            const alarmLookup: KeyValue = {3: "overload", 4: "leakage", 5: "high_temperature"};

            const len = data.length;
            let i = 0;
            while (i < len) {
                if (Object.hasOwn(alarmLookup, data[i])) {
                    const alarm = alarmLookup[data[i]];
                    const state = lookup[data[i + 1]];
                    const threshold = data[i + 3] | (data[i + 2] << 8);
                    result[`${alarm}_breaker`] = state;
                    result[`${alarm}_threshold`] = threshold;
                }
                i += 4;
            }
            return result;
        },
    },
    threshold_3: {
        to: async (v: number, meta: Tz.Meta) => {
            const entity = meta.device.endpoints[0];
            const onOffLookup = {on: 1, off: 0};
            const sendCommand = utils.getMetaValue(entity, meta.mapped, "tuyaSendCommand", undefined, "dataRequest");

            if (meta.message.over_current_threshold) {
                const state = meta.state.over_current_breaker;
                const buf = Buffer.from([
                    1,
                    utils.getFromLookup(state, onOffLookup, 0),
                    0,
                    utils.toNumber(meta.message.over_current_threshold, "over_current_threshold"),
                ]);
                await sendDataPointRaw(entity, 18, buf, sendCommand, 1);
            } else if (meta.message.over_current_breaker) {
                const threshold = meta.state.over_current_threshold;
                const buf = Buffer.from([
                    1,
                    utils.getFromLookup(meta.message.over_current_breaker, onOffLookup, 0),
                    0,
                    utils.toNumber(threshold, "over_current_threshold"),
                ]);
                await sendDataPointRaw(entity, 18, buf, sendCommand, 1);
            } else if (meta.message.over_voltage_threshold) {
                const state = meta.state.over_voltage_breaker;
                const buf = Buffer.alloc(8);
                buf.writeUInt8(3, 4);
                buf.writeUInt8(utils.getFromLookup(state, onOffLookup, 0), 5);
                buf.writeUInt16BE(utils.toNumber(meta.message.over_voltage_threshold, "over_voltage_threshold"), 6);
                await sendDataPointRaw(entity, 18, buf, sendCommand, 1);
            } else if (meta.message.over_voltage_breaker) {
                const threshold = meta.state.over_voltage_threshold;
                const buf = Buffer.alloc(8);
                buf.writeUInt8(3, 4);
                buf.writeUInt8(utils.getFromLookup(meta.message.over_voltage_breaker, onOffLookup, 0), 5);
                buf.writeUInt16BE(utils.toNumber(threshold, "over_voltage_threshold"), 6);
                await sendDataPointRaw(entity, 18, buf, sendCommand, 1);
            } else if (meta.message.under_voltage_threshold) {
                const state = meta.state.under_voltage_breaker;
                const buf = Buffer.alloc(12);
                buf.writeUInt8(4, 8);
                buf.writeUInt8(utils.getFromLookup(state, onOffLookup, 0), 9);
                buf.writeUInt16BE(utils.toNumber(meta.message.under_voltage_threshold, "under_voltage_threshold"), 10);
                await sendDataPointRaw(entity, 18, buf, sendCommand, 1);
            } else if (meta.message.under_voltage_breaker) {
                const threshold = meta.state.under_voltage_threshold;
                const buf = Buffer.alloc(12);
                buf.writeUInt8(4, 8);
                buf.writeUInt8(utils.getFromLookup(meta.message.under_voltage_breaker, onOffLookup, 0), 9);
                buf.writeUInt16BE(utils.toNumber(threshold, "under_voltage_threshold"), 10);
                await sendDataPointRaw(entity, 18, buf, sendCommand, 1);
            } else if (meta.message.insufficient_balance_threshold) {
                const state = meta.state.insufficient_balance_breaker;
                const buf = Buffer.alloc(16);
                buf.writeUInt8(8, 12);
                buf.writeUInt8(utils.getFromLookup(state, onOffLookup, 0), 13);
                buf.writeUInt16BE(utils.toNumber(meta.message.insufficient_balance_threshold, "insufficient_balance_threshold"), 14);
                await sendDataPointRaw(entity, 18, buf, sendCommand, 1);
            } else if (meta.message.insufficient_balance_breaker) {
                const threshold = meta.state.insufficient_balance_threshold;
                const buf = Buffer.alloc(16);
                buf.writeUInt8(8, 12);
                buf.writeUInt8(utils.getFromLookup(meta.message.insufficient_balance_breaker, onOffLookup, 0), 13);
                buf.writeUInt16BE(utils.toNumber(threshold, "insufficient_balance_threshold"), 14);
                await sendDataPointRaw(entity, 18, buf, sendCommand, 1);
            }
        },
        from: (v: string) => {
            const data = Buffer.from(v, "base64");
            const result: KeyValue = {};
            const lookup: KeyValue = {0: "OFF", 1: "ON"};
            const alarmLookup: KeyValue = {1: "over_current", 3: "over_voltage", 4: "under_voltage", 8: "insufficient_balance"};

            const len = data.length;
            let i = 0;
            while (i < len) {
                if (Object.hasOwn(alarmLookup, data[i])) {
                    const alarm = alarmLookup[data[i]];
                    const state = lookup[data[i + 1]];
                    const threshold = data[i + 3] | (data[i + 2] << 8);
                    result[`${alarm}_breaker`] = state;
                    result[`${alarm}_threshold`] = threshold;
                }
                i += 4;
            }
            return result;
        },
    },
    threshold_4: {
        from: (v: Buffer) => parseThresholds(v, alarmSet1ThresholdDefinitions),

        to: (v: AlarmSet1Input, meta: AlarmSet1MetaState) => encodeThresholds(v, meta.state.alarm_set_1 || {}, alarmSet1ThresholdDefinitions),
    },
    threshold_5: {
        from: (v: Buffer) => {
            const result = parseThresholds(v, alarmSet2ThresholdDefinitions);
            if (result["over_current_threshold"]) {
                result["over_current_threshold"] = Number(result["over_current_threshold"]) / 10;
            }
            return result;
        },
        to: (v: AlarmSet2Input, meta: AlarmSet2MetaState) => {
            const vEncoded = {...v};
            if (v["over_current_threshold"]) {
                vEncoded["over_current_threshold"] = Number(v["over_current_threshold"] * 10);
            }
            return encodeThresholds(vEncoded, meta.state.alarm_set_2 || {}, alarmSet2ThresholdDefinitions);
        },
    },
    threshold_6: {
        from: (v: Buffer) => {
            const result = parseThresholds(v, alarmSet3ThresholdDefinitions);
            if (result["lost_flow_threshold"]) {
                result["lost_flow_threshold"] = Number(result["lost_flow_threshold"]) / 10;
            }
            return result;
        },
        to: (v: AlarmSet3Input, meta: AlarmSet3MetaState) => {
            const vEncoded = {...v};
            if (v["lost_flow_threshold"]) {
                vEncoded["lost_flow_threshold"] = Number(v["lost_flow_threshold"] * 10);
            }
            return encodeThresholds(vEncoded, meta.state.alarm_set_3 || {}, alarmSet3ThresholdDefinitions);
        },
    },
    threshold_7: {
        from: (v: Buffer) => {
            const result = parseThresholds(v, alarmSet1BThresholdDefinitions);
            if (result["rs485_baud_rate"]) {
                result["rs485_baud_rate"] = 1200 * 2 ** Number(result["rs485_baud_rate"]);
            }
            if (result["rs485_data_format"]) {
                result["rs485_data_format"] = utils.getFromLookup(result["rs485_data_format"], {81: "N81", 82: "E81", 83: "O81", 84: "N82"});
            }
            return result;
        },
        to: (v: AlarmSet1BInput, meta: AlarmSet1BMetaState) => {
            const vEncoded = {...v};
            if (v["rs485_baud_rate"]) {
                vEncoded["rs485_baud_rate"] = Math.log2(Number(v["rs485_baud_rate"]) / 1200);
            }
            if (v["rs485_data_format"]) {
                vEncoded["rs485_data_format"] = utils.getFromLookup(v["rs485_data_format"], {N81: 81, E81: 82, O81: 83, N82: 84});
            }
            return encodeThresholds(vEncoded, meta.state.alarm_set_1 || {}, alarmSet1BThresholdDefinitions);
        },
    },
    threshold_8: {
        from: (v: Buffer) => {
            const result = parseThresholds(v, alarmSet2ThresholdDefinitions);
            if (result["data_reporting_interval"]) {
                result["data_reporting_interval"] = Number(result["data_reporting_interval"]) / 2;
            }
            return result;
        },
        to: (v: AlarmSet2Input, meta: AlarmSet2MetaState) => {
            const vEncoded = {...v};
            if (v["data_reporting_interval"]) {
                vEncoded["data_reporting_interval"] = Number(v["data_reporting_interval"] * 2);
            }
            return encodeThresholds(vEncoded, meta.state.alarm_set_2 || {}, alarmSet2ThresholdDefinitions);
        },
    },
    selfTestResult: valueConverterBasic.lookup({checking: 0, success: 1, failure: 2, others: 3}),
    lockUnlock: valueConverterBasic.lookup({LOCK: true, UNLOCK: false}),
    thermostatHolidayStartStop: {
        from: (v: string) => {
            const start = {
                year: v.slice(0, 4),
                month: v.slice(4, 6),
                day: v.slice(6, 8),
                hours: v.slice(8, 10),
                minutes: v.slice(10, 12),
            };
            const end = {
                year: v.slice(12, 16),
                month: v.slice(16, 18),
                day: v.slice(18, 20),
                hours: v.slice(20, 22),
                minutes: v.slice(22, 24),
            };
            const startStr = `${start.year}/${start.month}/${start.day} ${start.hours}:${start.minutes}`;
            const endStr = `${end.year}/${end.month}/${end.day} ${end.hours}:${end.minutes}`;
            return `${startStr} | ${endStr}`;
        },
        to: (v: string) => {
            const numberPattern = /\d+/g;
            // @ts-expect-error ignore
            return v.match(numberPattern).join([]).toString();
        },
    },
    thermostatHolidayStartStopUnixTS: {
        // converts 8-byte big-endian 2 times Unix timestamps array to "YYYY/MM/DD HH:MM | YYYY/MM/DD HH:MM" string
        from: (v: number[]) => {
            if (v?.length !== 8) return "";

            // Convert first 4 bytes → start Unix timestamp
            const startUnixTS = (v[0] << 24) | (v[1] << 16) | (v[2] << 8) | v[3];
            // Convert next 4 bytes → end Unix timestamp
            const endUnixTS = (v[4] << 24) | (v[5] << 16) | (v[6] << 8) | v[7];

            const fmt = (date: Date) => {
                const year = date.getUTCFullYear();
                const month = String(date.getUTCMonth() + 1).padStart(2, "0"); // +1 as JavaScript months are zero-based
                const day = String(date.getUTCDate()).padStart(2, "0");
                const hours = String(date.getUTCHours()).padStart(2, "0");
                const minutes = String(date.getUTCMinutes()).padStart(2, "0");
                return `${year}/${month}/${day} ${hours}:${minutes}`;
            };

            return `${fmt(new Date(startUnixTS * 1000))} | ${fmt(new Date(endUnixTS * 1000))}`;
        },

        to: (v: string) => {
            // converts from string "YYYY/MM/DD HH:MM | YYYY/MM/DD HH:MM" to 8-byte array
            const [startDate, endDate] = v.split("|").map((s) => s.trim());

            const parse = (s: string) => {
                const [datePart, timePart] = s.split(" ");
                const [y, m, d] = datePart.split("/").map(Number);
                const [h, min] = timePart.split(":").map(Number);
                const unix = Math.floor(Date.UTC(y, m - 1, d, h, min) / 1000);
                return [(unix >> 24) & 0xff, (unix >> 16) & 0xff, (unix >> 8) & 0xff, unix & 0xff];
            };

            return [...parse(startDate), ...parse(endDate)]; // ... to unpack arrays into elements
        },
    },
    thermostatScheduleDaySingleDP: {
        from: (v: number[]) => {
            // day split to 10 min segments = total 144 segments
            const maxPeriodsInDay = 10;
            const periodSize = 3;
            const schedule = [];

            for (let i = 0; i < maxPeriodsInDay; i++) {
                const time = v[i * periodSize];
                const totalMinutes = time * 10;
                const hours = totalMinutes / 60;
                const rHours = Math.floor(hours);
                const minutes = (hours - rHours) * 60;
                const rMinutes = Math.round(minutes);
                const strHours = rHours.toString().padStart(2, "0");
                const strMinutes = rMinutes.toString().padStart(2, "0");
                const tempHexArray = [v[i * periodSize + 1], v[i * periodSize + 2]];
                const tempRaw = Buffer.from(tempHexArray).readUIntBE(0, tempHexArray.length);
                const temp = tempRaw / 10;
                schedule.push(`${strHours}:${strMinutes}/${temp}`);
                if (rHours === 24) break;
            }

            return schedule.join(" ");
        },
        to: (v: KeyValue, meta: Tz.Meta) => {
            const dayByte: KeyValue = {
                monday: 1,
                tuesday: 2,
                wednesday: 4,
                thursday: 8,
                friday: 16,
                saturday: 32,
                sunday: 64,
            };
            const weekDay = v.week_day;
            utils.assertString(weekDay, "week_day");
            if (Object.keys(dayByte).indexOf(weekDay) === -1) {
                throw new Error(`Invalid "week_day" property value: ${weekDay}`);
            }
            let weekScheduleType = "separate";
            if (meta.state?.working_day) {
                weekScheduleType = String(meta.state.working_day);
            }
            const payload = [];

            switch (weekScheduleType) {
                case "mon_sun":
                    payload.push(127);
                    break;
                case "mon_fri+sat+sun":
                    if (["saturday", "sunday"].indexOf(weekDay) === -1) {
                        payload.push(31);
                        break;
                    }
                    payload.push(dayByte[weekDay]);
                    break;
                case "separate":
                    payload.push(dayByte[weekDay]);
                    break;
                default:
                    throw new Error('Invalid "working_day" property, need to set it before');
            }

            // day split to 10 min segments = total 144 segments
            const maxPeriodsInDay = 10;
            utils.assertString(v.schedule, "schedule");
            const schedule = v.schedule.split(" ");
            const schedulePeriods = schedule.length;
            if (schedulePeriods > 10) throw new Error(`There cannot be more than 10 periods in the schedule: ${v}`);
            if (schedulePeriods < 2) throw new Error(`There cannot be less than 2 periods in the schedule: ${v}`);
            // biome-ignore lint/suspicious/noImplicitAnyLet: ignored using `--suppress`
            let prevHour;

            for (const period of schedule) {
                const timeTemp = period.split("/");
                const hm = timeTemp[0].split(":", 2);
                const h = Number.parseInt(hm[0], 10);
                const m = Number.parseInt(hm[1], 10);
                const temp = Number.parseFloat(timeTemp[1]);
                if (h < 0 || h > 24 || m < 0 || m >= 60 || m % 10 !== 0 || temp < 5 || temp > 30 || temp % 0.5 !== 0) {
                    throw new Error(`Invalid hour, minute or temperature of: ${period}`);
                }
                if (prevHour > h) {
                    throw new Error(`The hour of the next segment can't be less than the previous one: ${prevHour} > ${h}`);
                }
                prevHour = h;
                const segment = (h * 60 + m) / 10;
                const tempHexArray = convertDecimalValueTo2ByteHexArray(temp * 10);
                payload.push(segment, ...tempHexArray);
            }

            // Add "technical" periods to be valid payload
            for (let i = 0; i < maxPeriodsInDay - schedulePeriods; i++) {
                // by default it sends 9000b2, it's 24 hours and 18 degrees
                payload.push(144, 0, 180);
            }

            return payload;
        },
    },
    thermostatScheduleDayMultiDP: {
        from: (v: string) => valueConverter.thermostatScheduleDayMultiDPWithTransitionCount().from(v),
        to: (v: string) => valueConverter.thermostatScheduleDayMultiDPWithTransitionCount().to(v),
    },
    thermostatScheduleDayMultiDPWithTransitionCount: (
        transitionCount = 4,
        {scale = 10, minTemperature = 5, maxTemperature = 35}: ThermostatScheduleTemperatureOptions = {},
    ) => {
        return {
            from: (v: string) => {
                const schedule = [];
                for (let index = 1; index < transitionCount * 4 - 1; index = index + 4) {
                    schedule.push(
                        // @ts-expect-error
                        `${String(Number.parseInt(v[index + 0], 10)).padStart(2, "0")}:${String(Number.parseInt(v[index + 1], 10)).padStart(2, "0")}/${(Number.parseFloat((v[index + 2] << 8) + v[index + 3]) / scale).toFixed(1)}`,
                    );
                }
                return schedule.join(" ");
            },
            to: (v: string) => {
                const payload = [0];
                const transitions = v.split(" ");
                if (transitions.length !== transitionCount) {
                    throw new Error(`Invalid schedule: there should be ${transitionCount} transitions`);
                }
                for (const transition of transitions) {
                    const timeTemp = transition.split("/");
                    if (timeTemp.length !== 2) {
                        throw new Error(`Invalid schedule: wrong transition format: ${transition}`);
                    }
                    const hourMin = timeTemp[0].split(":");
                    const hour = Number.parseInt(hourMin[0], 10);
                    const min = Number.parseInt(hourMin[1], 10);
                    const temperature = Math.floor(Number.parseFloat(timeTemp[1]) * scale);
                    if (
                        hour < 0 ||
                        hour > 24 ||
                        min < 0 ||
                        min > 60 ||
                        temperature < minTemperature * scale ||
                        temperature > maxTemperature * scale
                    ) {
                        throw new Error(`Invalid hour, minute or temperature of: ${transition}`);
                    }
                    payload.push(hour, min, (temperature & 0xff00) >> 8, temperature & 0xff);
                }
                return payload;
            },
        };
    },
    thermostatScheduleDayMultiDPWithDayNumber: (dayNum: number, transitionCount = 4, options: ThermostatScheduleTemperatureOptions = {}) => {
        return {
            from: (v: string) => valueConverter.thermostatScheduleDayMultiDPWithTransitionCount(transitionCount, options).from(v),
            to: (v: string) => {
                const data = valueConverter.thermostatScheduleDayMultiDPWithTransitionCount(transitionCount, options).to(v);
                data[0] = dayNum;
                return data;
            },
        };
    },
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    thermostatScheduleDayMultiDP_TRV602Z: {
        from: (v: string) => {
            const schedule = [];
            for (let index = 1; index < 24; index = index + 4) {
                const firstByte = (Number.parseInt(v[index + 0], 10) - 192) << 8;
                const secondByte = Number.parseInt(v[index + 1], 10);

                const minutesSinceMidnight = firstByte | secondByte;

                const hour = Math.floor(minutesSinceMidnight / 60);
                const minutes = minutesSinceMidnight % 60;
                const preset = Number.parseInt(v[index + 2], 10) >> 4;

                schedule.push(
                    `${String(hour).padStart(2, "0")}:${String(minutes).padStart(2, "0")}/${(Number.parseFloat(v[index + 3]) / 10.0).toFixed(1)}/${preset}`,
                );
            }
            return schedule.join(" ");
        },
        to: (v: string) => {
            const payload = [];
            const transitions = v.split(" ");
            if (transitions.length !== 6) {
                throw new Error("Invalid schedule: there should be 6 transitions");
            }
            for (const transition of transitions) {
                const timeTempPreset = transition.split("/");
                if (timeTempPreset.length !== 3) {
                    throw new Error(`Invalid schedule: wrong transition format: ${transition}`);
                }
                const hourMin = timeTempPreset[0].split(":");
                const hour = Number.parseInt(hourMin[0], 10);
                const min = Number.parseInt(hourMin[1], 10);
                const temperature = Math.floor(Number.parseFloat(timeTempPreset[1]) * 10);
                const preset = Number.parseInt(timeTempPreset[2], 10);
                if (hour < 0 || hour > 24 || min < 0 || min > 60 || temperature < 50 || temperature > 300) {
                    throw new Error(`Invalid hour, minute or temperature of: ${transition}`);
                }
                if (preset !== 2 && preset !== 3) {
                    throw new Error(`Invalid preset (2 = eco, 3 = comfort) of: ${transition}`);
                }

                const minutesSinceMidnight = hour * 60 + min;

                const firstByte = ((minutesSinceMidnight & 3840) >> 8) + 192;
                const secondByte = minutesSinceMidnight & 255;

                payload.push(firstByte, secondByte, preset * 16, temperature);
            }
            return payload;
        },
    },
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    thermostatScheduleDayMultiDP_TRV602Z_WithDayNumber: (dayNum: number) => {
        return {
            from: (v: string) => valueConverter.thermostatScheduleDayMultiDP_TRV602Z.from(v),
            to: (v: string) => {
                const data = valueConverter.thermostatScheduleDayMultiDP_TRV602Z.to(v);
                data.unshift(dayNum);
                return data;
            },
        };
    },
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    thermostatScheduleDayMultiDP_TRV603WZ: {
        // Custom schedule value converter for TRV603-WZ 8 pair schedule per day
        // Structure:
        //   [0] metadata (unknown purpose, preserved)
        //   [1] count = number of subsequent bytes (must be even: pairs*2)
        //   [2..] alternating (timeByte, thermByte) pairs.
        // Encoding rules:
        //   timeByte = hour * 10 + (minute / 10) (minute must be multiple of 10)
        //   thermByte = 2 * temperatureC   (temperature in 0.5°C steps)
        // Decoded textual schedule format:
        //   "HH:MM/TT.T HH:MM/TT.T HH:MM/TT.T HH:MM/TT.T HH:MM/TT.T HH:MM/TT.T HH:MM/TT.T HH:MM/TT.T"
        from: (v: number[]) => {
            if (!v || v.length < 4) return "";
            // const meta = v[0];  // (always 7?)
            const count = v[1];
            const segments = [];
            for (let i = 0; i < count; i += 2) {
                const timeByte = v[2 + i];
                const thermByte = v[2 + i + 1];
                const hour = Math.floor(timeByte / 10);
                const minutes = (timeByte % 10) * 10;
                const thermC = thermByte / 2;
                segments.push(`${String(hour).padStart(2, "0")}:${String(minutes).padStart(2, "0")}/${thermC.toFixed(1)}`);
            }
            return segments.join(" ");
        },
        to: (v: string) => {
            const parts = v.split(/\s+/).filter(Boolean);
            const payload = [];
            const meta = 7; // keep observed metadata value;
            payload.push(meta); // index 0
            payload.push(parts.length * 2); // index 1: count of subsequent bytes
            for (const segment of parts) {
                // Segment format: HH:MM/TT.T  (e.g. 06:30/21.0 or 17:30/21.5)
                const match = segment.match(/^(\d{2}):(\d{2})\/(\d{1,2}(?:\.5|\.0)?)$/);
                if (!match) throw new Error(`Invalid schedule segment "${segment}", expected format "HH:MM/TT.T"`);
                const hour = Number(match[1]);
                if (hour < 0 || hour >= 24) throw new Error(`Invalid hour "${hour}" in schedule segment "${segment}", must be 0-23`);
                const minute = Number(match[2]);
                if (minute < 0 || minute > 59) throw new Error(`Invalid minute "${minute}" in schedule segment "${segment}", must be 0-59`);
                const thermC = Number(match[3]);
                const timeByte = hour * 10 + minute / 10;
                const thermByte = Math.round(thermC * 2);
                payload.push(timeByte, thermByte);
            }
            return payload;
        },
    },
    thermostatSchedule: {
        from: (value: string): ThermostatSchedule[] => {
            const buffer = Buffer.from(value, "base64");
            const schedules: ThermostatSchedule[] = [];
            const scheduleLength = 12;

            for (let offset = 0; offset < buffer.length; offset += scheduleLength) {
                const b = buffer.slice(offset, offset + scheduleLength);

                // temperature
                const raw = b.readUInt16BE(3);
                const temperatureF = (raw - 0x8000) / 10;

                // time in minutes from midnight
                const startMinutes = b.readUInt16BE(5);
                const endMinutes = b.readUInt16BE(7);

                function minutesToTime(m: number) {
                    return {
                        hour: Math.floor(m / 60),
                        minute: m % 60,
                    };
                }

                const daysMask = b[9];

                schedules.push({
                    enabled: (b[1] & 0x80) !== 0,
                    work_mode: b[2] === 0x02 ? "cooling" : "heating",
                    temperature_f: temperatureF,
                    start: minutesToTime(startMinutes),
                    end: minutesToTime(endMinutes),
                    week_days: {
                        sunday: !!(daysMask & 0x01),
                        monday: !!(daysMask & 0x02),
                        tuesday: !!(daysMask & 0x04),
                        wednesday: !!(daysMask & 0x08),
                        thursday: !!(daysMask & 0x10),
                        friday: !!(daysMask & 0x20),
                        saturday: !!(daysMask & 0x40),
                    },
                });
            }

            return schedules;
        },
        to: (schedules: ThermostatSchedule[]) => {
            const scheduleLength = 12;
            const buffers = [];

            for (const schedule of schedules) {
                const b = Buffer.alloc(scheduleLength, 0x00);

                if (schedule.enabled) {
                    b[1] |= 0x80;
                }

                b[2] = schedule.work_mode === "cooling" ? 0x02 : 0x00;

                const temperatureF = schedule.temperature_f;
                const rawTemperature = Math.round(temperatureF * 10) + 0x8000;
                b.writeUInt16BE(rawTemperature & 0xffff, 3);

                const startMinutes = schedule.start.hour * 60 + schedule.start.minute;
                b.writeUInt16BE(startMinutes, 5);

                const endMinutes = schedule.end.hour * 60 + schedule.end.minute;
                b.writeUInt16BE(endMinutes, 7);

                let daysMask = 0;
                if (schedule.week_days.sunday) daysMask |= 0x01;
                if (schedule.week_days.monday) daysMask |= 0x02;
                if (schedule.week_days.tuesday) daysMask |= 0x04;
                if (schedule.week_days.wednesday) daysMask |= 0x08;
                if (schedule.week_days.thursday) daysMask |= 0x10;
                if (schedule.week_days.friday) daysMask |= 0x20;
                if (schedule.week_days.saturday) daysMask |= 0x40;
                b[9] = daysMask;

                b[10] = 0x02;

                let sum = 0;
                for (let i = 0; i <= 9; i++) {
                    sum += b[i];
                }
                b[11] = sum & 0xff;

                buffers.push(b);
            }

            return Buffer.concat(buffers).toString("base64");
        },
    },
    tv02Preset: () => {
        return {
            from: (v: number) => {
                if (v === 0) return "auto";
                if (v === 1) return "manual";
                return "holiday"; // 2 and 3 are holiday
            },
            to: (v: string, meta: Tz.Meta) => {
                if (v === "auto") return new Enum(0);
                if (v === "manual") return new Enum(1);
                if (v === "holiday") {
                    // https://github.com/Koenkk/zigbee2mqtt/issues/20486
                    if (meta.device.manufacturerName === "_TZE200_mudxchsu") return new Enum(2);
                    return new Enum(3);
                }
                throw new Error(`Unsupported preset '${v}'`);
            },
        };
    },
    /** @deprecated left for compatibility, use {@link thermostatSystemModeAndPresetMap} */
    thermostatSystemModeAndPreset: (toKey: string) => {
        return {
            from: (v: string) => {
                utils.assertNumber(v, "system_mode");
                const presetLookup: KeyValueNumberString = {0: "auto", 1: "manual", 2: "off", 3: "on"};
                const systemModeLookup: KeyValueNumberString = {0: "auto", 1: "auto", 2: "off", 3: "heat"};
                return {preset: presetLookup[v], system_mode: systemModeLookup[v]};
            },
            to: (v: string) => {
                const presetLookup: KeyValueStringEnum = {auto: new Enum(0), manual: new Enum(1), off: new Enum(2), on: new Enum(3)};
                const systemModeLookup: KeyValueStringEnum = {auto: new Enum(1), off: new Enum(2), heat: new Enum(3)};
                const lookup: KeyValueStringEnum = toKey === "preset" ? presetLookup : systemModeLookup;
                return utils.getFromLookup(v, lookup);
            },
        };
    },
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    ZWT198_schedule: {
        from: (value: number[], meta: Fz.Meta, options: KeyValue) => {
            const programmingMode = [];

            for (let i = 0; i < 8; i++) {
                const start = i * 4;

                const time = `${value[start].toString().padStart(2, "0")}:${value[start + 1].toString().padStart(2, "0")}`;
                const temp = (value[start + 2] * 256 + value[start + 3]) / 10;
                const tempStr = `${temp.toFixed(1)}°C`;
                programmingMode.push(`${time}/${tempStr}`);
            }
            return {
                schedule_weekday: programmingMode.slice(0, 6).join(" "),
                schedule_holiday: programmingMode.slice(6, 8).join(" "),
            };
        },
        to: (v: string, meta: Tz.Meta) => {
            const payload: number[] = [];
            let weekdayFormat: string;
            let holidayFormat: string;

            if (meta.message.schedule_weekday != null) {
                weekdayFormat = v;
                holidayFormat = meta.state.schedule_holiday as string;
            } else {
                weekdayFormat = meta.state.schedule_weekday as string;
                holidayFormat = v;
            }

            function scheduleToRaw(key: string, input: string, number: number, payload: number[], meta: Tz.Meta) {
                const items = input.trim().split(/\s+/);

                if (items.length !== number) {
                    throw new Error(`Wrong number of items for ${key} :${items.length}`);
                }
                for (let i = 0; i < number; i++) {
                    const timeTemperature = items[i].split("/");
                    if (timeTemperature.length !== 2) {
                        throw new Error(`Invalid schedule: wrong transition format: ${items[i]}`);
                    }
                    const hourMinute = timeTemperature[0].split(":", 2);
                    const hour = Number.parseInt(hourMinute[0], 10);
                    const minute = Number.parseInt(hourMinute[1], 10);
                    const temperature = Number.parseFloat(timeTemperature[1]);

                    if (
                        !utils.isNumber(hour) ||
                        !utils.isNumber(temperature) ||
                        !utils.isNumber(minute) ||
                        hour < 0 ||
                        hour >= 24 ||
                        minute < 0 ||
                        minute >= 60 ||
                        temperature < 5 ||
                        temperature >= 35
                    ) {
                        throw new Error(
                            `Invalid hour, minute or temperature (5<t<35) in ${key} of: \`${items[i]}\`; Format is \`hh:m/cc.c\` or \`hh:mm/cc.c°C\``,
                        );
                    }
                    const temperature10 = Math.round(temperature * 10);

                    payload.push(hour, minute, (temperature10 >> 8) & 0xff, temperature10 & 0xff);
                }
                return;
            }

            scheduleToRaw("schedule_weekday", weekdayFormat, 6, payload, meta);
            scheduleToRaw("schedule_holiday", holidayFormat, 2, payload, meta);

            // Returned as raw payload, tuyaBase sends it to the datapoint of the matching entry
            return payload;
        },
    },
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    PO_BOCO_ELEC_schedule: (day: number) => ({
        to: (v: string) => {
            const payload = [80 + day];
            const modeMapping: Record<string, number> = {
                off: 5,
                antifrost: 4,
                eco: 3,
                "comfort_-2": 2,
                "comfort_-1": 1,
                comfort: 0,
            };

            const items = v.split(" / ");
            items.forEach((item) => {
                if (Object.keys(modeMapping).includes(item)) {
                    payload.push(modeMapping[item]);
                } else {
                    const time = item.split(":");
                    const hours = Number.parseInt(time[0], 10);
                    const minutes = Math.floor(Number.parseInt(time[1], 10) / 5);
                    const total = hours * 12 + minutes;
                    if (total > 0) {
                        // Times don't fit in a byte (24:00 = 288), bit 8 is stored in bit 6 of the preceding mode byte.
                        if (total > 255) payload[payload.length - 1] |= 0x40;
                        payload.push(total & 0xff);
                    }
                }
            });

            return payload;
        },
        from: (v: number[]) => {
            const payload = [];
            const modeMapping: Record<number, string> = {
                5: "off",
                4: "antifrost",
                3: "eco",
                2: "comfort_-2",
                1: "comfort_-1",
                0: "comfort",
            };

            for (let index = 1; index < v.length; index += 2) {
                const item = v[index];
                const mode = modeMapping[item & 0x3f];
                if (mode === undefined) break;
                payload.push(mode);

                if (index + 1 >= v.length) break;
                const time = ((item & 0x40) << 2) | v[index + 1];
                // 24:00 ends the schedule, the remaining bytes are padding.
                if (time >= 288) break;

                const date = new Date();
                date.setHours(0, time * 5);
                const hours = date.getHours().toString().padStart(2, "0");
                const minutes = date.getMinutes().toString().padStart(2, "0");
                payload.push(`${hours}:${minutes}`);
            }
            return payload.join(" / ");
        },
    }),
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    PO_BOCO_ELEC_holiday: {
        to: (v: string) => {
            const payload = [];
            const regex =
                /(?<startYear>\d{4})\/(?<startMonth>\d{2})\/(?<startDay>\d{2})\s(?<startHours>\d{2}):(?<startMinutes>\d{2}) \| (?<endYear>\d{4})\/(?<endMonth>\d{2})\/(?<endDay>\d{2})\s(?<endHours>\d{2}):(?<endMinutes>\d{2}) \| (?<mode>off|antifrost|eco|comfort_-2|comfort_-1|comfort)$/g;
            const regexResult = regex.exec(v);

            if (!regexResult)
                throw new Error(
                    "Invalid syntax. Should be" +
                        "`startYear/startMonth/startDay startHours:startMinutes | endYear/endMonth/endDay endHours:endMinutes  | mode`. " +
                        "For example: `2024/12/12 09:00 | 2024/12/14 10:00 | comfort`",
                );

            const {startYear, startMonth, startDay, startHours, startMinutes, endYear, endMonth, endDay, endHours, endMin, mode} = regexResult.groups;
            const startDate = new Date(
                Number.parseInt(startYear, 10),
                Number.parseInt(startMonth, 10) - 1,
                Number.parseInt(startDay, 10),
                Number.parseInt(startHours, 10),
                Number.parseInt(startMinutes, 10),
            );
            const endDate = new Date(
                Number.parseInt(endYear, 10),
                Number.parseInt(endMonth, 10) - 1,
                Number.parseInt(endDay, 10),
                Number.parseInt(endHours, 10),
                Number.parseInt(startMinutes, 10),
            );
            const diffHours = Math.abs(startDate.getTime() - endDate.getTime()) / 36e5;
            const modeMapping: Record<string, number> = {
                off: 5,
                antifrost: 4,
                eco: 3,
                "comfort_-2": 2,
                "comfort_-1": 1,
                comfort: 0,
            };

            if (endMin) logger.warning("The end date minutes will be ignore.", NS);

            if (diffHours > 255) throw new Error("You cannot set an interval superior at 255 hours.");
            if (startDate.getTime() > endDate.getTime()) throw new Error("You cannot set a negative interval.");

            payload.push(
                Number.parseInt(startYear.slice(2), 10),
                Number.parseInt(startMonth, 10),
                Number.parseInt(startDay, 10),
                Number.parseInt(startHours, 10),
                Number.parseInt(startMinutes, 10),
                modeMapping[mode],
                0,
                diffHours,
            );

            return payload;
        },
        from: (v: number[]) => {
            const startYear = `2${v[0].toString().padStart(3, "0")}`;
            const startMonth = v[1].toString().padStart(2, "0");
            const startDay = v[2].toString().padStart(2, "0");
            const startHours = v[3].toString().padStart(2, "0");
            const startMinutes = v[4].toString().padStart(2, "0");
            const mode = v[5];
            const diffHours = v[7];
            const modeMapping: Record<number, string> = {
                5: "off",
                4: "antifrost",
                3: "eco",
                2: "comfort_-2",
                1: "comfort_-1",
                0: "comfort",
            };
            const endDate = new Date(
                Number.parseInt(startYear, 10),
                Number.parseInt(startMonth, 10) - 1,
                Number.parseInt(startDay, 10),
                Number.parseInt(startHours, 10),
                Number.parseInt(startMinutes, 10),
            );
            endDate.setHours(endDate.getHours() + diffHours);
            const endYear = endDate.getFullYear().toString();
            const endMonth = (endDate.getMonth() + 1).toString().padStart(2, "0");
            const endDay = endDate.getDate().toString().padStart(2, "0");
            const endHours = endDate.getHours().toString().padStart(2, "0");

            return (
                `${startYear}/${startMonth}/${startDay} ${startHours}:${startMinutes}` +
                ` | ${endYear}/${endMonth}/${endDay} ${endHours}:${startMinutes}` +
                ` | ${modeMapping[mode]}`
            );
        },
    },
    TV02SystemMode: {
        to: async (v: number, meta: Tz.Meta) => {
            const entity = meta.device.endpoints[0];
            if (meta.message.system_mode) {
                if (meta.message.system_mode === "off") {
                    await sendDataPointBool(entity, 107, true, "dataRequest", 1);
                } else {
                    await sendDataPointEnum(entity, 2, 1, "dataRequest", 1); // manual
                }
            } else if (meta.message.heating_stop) {
                if (meta.message.heating_stop === "ON") {
                    await sendDataPointBool(entity, 107, true, "dataRequest", 1);
                } else {
                    await sendDataPointEnum(entity, 2, 1, "dataRequest", 1); // manual
                }
            }
        },
        from: (v: boolean) => {
            return {system_mode: v === false ? "heat" : "off", heating_stop: v === false ? "OFF" : "ON"};
        },
    },
    TV02FrostProtection: {
        to: async (v: unknown, meta: Tz.Meta) => {
            const entity = meta.device.endpoints[0];
            if (v === "ON") {
                await sendDataPointBool(entity, 10, true, "dataRequest", 1);
            } else {
                await sendDataPointEnum(entity, 2, 1, "dataRequest", 1); // manual
            }
        },
        from: (v: unknown) => {
            return {frost_protection: v === false ? "OFF" : "ON"};
        },
    },
    inverse: {to: (v: boolean) => !v, from: (v: boolean) => !v},
    onOffNotStrict: {from: (v: string) => (v ? "ON" : "OFF"), to: (v: string) => v === "ON"},
    errorOrBatteryLow: {
        from: (v: number, meta: Fz.Meta, options: KeyValue, publish: Publish) => {
            let batteryLow = false;
            if (v === 1) batteryLow = true;
            publish({error: v});
            return batteryLow;
        },
    },
    // https://developer.tuya.com/en/docs/connect-subdevices-to-gateways/tuya-zigbee-multiple-switch-access-standard?id=K9ik6zvnqr09m
    inchingSwitch: {
        to: (value: KeyValueAny) => {
            let result = "";
            for (let i = 1; i <= 6; i++) {
                if (value[`inching_control_${i}`] === undefined || value[`inching_time_${i}`] === undefined) continue;

                let state = value[`inching_control_${i}`] === "ENABLE" ? 1 : 0;
                if (i !== 1) {
                    // Bit 0 is the enable flag, the bits above it contain the zero-based channel
                    state += (i - 1) * 2;
                }
                const secs: number = Number.parseInt(value[`inching_time_${i}`], 10);
                // Build the 3 bytes directly: going via String.fromCharCode() and the default utf8
                // encoding turns any byte >= 0x80 into a 2 byte sequence, corrupting the payload.
                result += Buffer.from([state, secs >> 8, secs % 256]).toString("base64");
            }
            return result;
        },

        from: (value: string) => {
            // break the value into 4 char encoded char which will give 3 char when decoded
            const data: KeyValue = {};
            for (let i = 0; i < value.length; i += 4) {
                const bytes = Buffer.from(value.substring(i, i + 4), "base64");
                const cca0 = bytes[0];
                const cca1 = bytes[1];
                const cca2 = bytes[2];
                let tmp = 0;
                let status = "";
                // first value indicates the endpoint and if it is on or off
                // 0-1 - 1st endpoint, 2-3 - 2nd endpoint, ...
                switch (cca0) {
                    case 0:
                        data.inching_control_1 = "DISABLE";
                        data.inching_time_1 = (cca1 << 8) + cca2;
                        break;
                    case 1:
                        data.inching_control_1 = "ENABLE";
                        data.inching_time_1 = (cca1 << 8) + cca2;
                        break;
                    default:
                        // endpoint #
                        tmp = Math.trunc(cca0 / 2) + 1;
                        status = cca0 % 2 ? "ENABLE" : "DISABLE";
                        data[`inching_control_${tmp}`] = status;
                        data[`inching_time_${tmp}`] = (cca1 << 8) + cca2;
                }
            }
            return data;
        },
    },
    /** @param toMap the key is 'system_mode' or 'preset' related value */
    thermostatSystemModeAndPresetMap: ({
        fromMap = {},
        toMap = {},
    }: {
        fromMap?: {[modeId: number]: {deviceMode: string; systemMode: string; preset: string}};
        toMap?: {[key: string]: Enum};
    }) => {
        return {
            from: (v: string) => {
                utils.assertNumber(v, "system_mode");
                return {running_mode: fromMap[v].deviceMode, system_mode: fromMap[v].systemMode, preset: fromMap[v].preset};
            },
            to: (v: string) => {
                return utils.getFromLookup(v, toMap);
            },
        };
    },
    utf8String: {
        // Plain UTF-8 string datapoint. Both ends of the pipe work one byte per character:
        // `convertStringToHexArray()` takes `charCodeAt(0)` of every character when sending
        // and `getDataValue()` rebuilds the string with `String.fromCharCode()` when
        // receiving. So the UTF-8 bytes are carried as latin1 characters, otherwise
        // anything outside ASCII is truncated to a single byte.
        to: (v: string) => Buffer.from(String(v), "utf8").toString("latin1"),
        from: (v?: string) => (v ? Buffer.from(v, "latin1").toString("utf8") : ""),
    },

    utf16BEHexString: {
        // String -> hex (UTF-16BE)
        to: (v: string) => Buffer.from(v, "utf16le").swap16().toString("hex"),

        // hex (UTF-16BE) -> String
        from: (hex?: string) => {
            if (!hex) return "";
            const s = hex.trim();
            if ((s.length & 1) !== 0) return "";
            return Buffer.from(s, "hex").swap16().toString("utf16le");
        },
    },
    inchingSwitch2: {
        to: (value: InchingInput, meta: InchingMetaState) => {
            const currentState = meta.state.inching || {state: "OFF", minutes: 1, seconds: 0};

            const state = value.state !== undefined ? value.state : currentState.state;
            const minutes = value.minutes !== undefined ? value.minutes : currentState.minutes;
            const seconds = value.seconds !== undefined ? value.seconds : currentState.seconds;

            let totalSeconds = Math.max(1, minutes * 60 + seconds);
            if (totalSeconds > 65535) totalSeconds = 65535;

            const buf = Buffer.alloc(3);
            buf.writeUInt8(state === "ON" ? 1 : 0, 0);
            buf.writeUInt16BE(totalSeconds, 1);

            return buf.toString("base64");
        },
        from: (value: FromValue) => {
            const buf = typeof value === "string" ? Buffer.from(value, "base64") : Buffer.from(value);
            const state = buf.readUInt8(0) === 1 ? "ON" : "OFF";
            const totalSeconds = buf.readUInt16BE(1);

            const minutes = Math.floor(totalSeconds / 60);
            const seconds = totalSeconds % 60;

            return {state, minutes, seconds};
        },
    },
    circuitBreakerFaults: {
        from: (value: number) => {
            // value is a bitmap where each bit represents a fault flag
            const faults: string[] = [];
            for (let i = 0; i < circuitBreakerFaultList.length; i++) {
                const bit = 1 << i;
                if ((value & bit) === bit) {
                    faults.push(circuitBreakerFaultList[i]);
                }
            }
            return faults;
        },
    },
    circuitBreakerFaults1: {
        from: (value: number) => {
            // value is a bitmap where each bit represents a fault flag
            const faults: string[] = [];
            for (let i = 0; i < circuitBreakerFaultList.length; i++) {
                const bit = 1 << i;
                if ((value & bit) === bit) {
                    if (circuitBreakerFaultList[i] === "magnetism") faults.push("negative_power");
                    else faults.push(circuitBreakerFaultList[i]);
                }
            }
            return faults;
        },
    },
    reset: {
        to: (v: string) => {
            if (v === "RESET") return false;
        },
        from: (v: boolean) => {
            return "idle";
        },
    },
    energyBalanceAdd: {
        to: (v: number) => {
            return v * 100;
        },
        from: (v: number) => {
            return 0;
        },
    },
    circuitBreakerStatus: valueConverterBasic.lookup({off: new Enum(0), consumption: new Enum(1), production: new Enum(2)}), // only 0-1 is confirmed
    cycleSchedule: {
        // https://developer.tuya.com/en/docs/iot/cycle_timing?id=Kb4vhzu0ryfwm
        // Configure device with schedules of alternating on/off cycles.
        // Between start and end (time of day), on selected days, repeat:
        // ON for onDuration, then OFF for offDuration.
        from: (v: string) => {
            const buf = Buffer.from(v, "base64");
            const schedules = [];
            for (let offset = 10; offset + 9 < buf.length; offset += 10) {
                schedules.push({
                    enabled: buf.readUInt8(offset) === 1,
                    daysMask: buf.readUInt8(offset + 1),
                    startTime: buf.readUInt16BE(offset + 2),
                    endTime: buf.readUInt16BE(offset + 4),
                    onDuration: buf.readUInt16BE(offset + 6),
                    offDuration: buf.readUInt16BE(offset + 8),
                    // unit is minutes
                });
            }
            return schedules;
        },
    },
    GX03ValveState: (zoneNum: number) => {
        const lookup: Record<number, string> = {0: "Manual", 1: "Auto", 2: "Closed"};
        return {
            from: (value: unknown, meta: Fz.Meta, options: KeyValue, publish: Publish) => {
                // Set initial value to both timers to unlock UI
                if (meta.state?.timer_1 === undefined) {
                    publish({
                        timer_1: 5,
                        timer_2: 5,
                    });
                    const endpoint = meta.device.getEndpoint(1);
                    void (async () => {
                        await sendDataPointValue(endpoint, 13, 5);
                        await sendDataPointValue(endpoint, 14, 5);
                    })();
                }
                // Reset the related countdown on valve closing
                if (value === 2) {
                    publish({[`countdown_${zoneNum}`]: 0});
                }
                if (typeof value === "number" && value in lookup) {
                    return lookup[value];
                }
                return `Unknown (${value})`;
            },
        };
    },
    autoAdjustment: {
        to: (v: string) => {
            return v === "START";
        },
        from: (v: boolean) => {
            return "idle";
        },
    },
    switchStates: {
        to: (v: string, meta: Tz.Meta) => {
            if (v === "SWITCH") {
                switch (meta.state.state) {
                    case "ON":
                        return false;
                    case "OFF":
                        return true;
                }
            }
        },
        from: (v: boolean) => {
            return "idle";
        },
    },
};

export enum TuyaLightSceneMode {
    Static = 0,
    Jump = 1,
    Gradient = 2,
}

export enum TuyaLightMode {
    White = 0,
    Color = 1,
    Scene = 2,
}

export interface TuyaLightSceneUnit {
    speed: number;
    duration: number;
    mode: TuyaLightSceneMode;
    h: number;
    s: number;
    v: number;
    b: number;
    t: number;
}

export interface TuyaLightScene {
    id: number;
    units: TuyaLightSceneUnit[];
}

/**
 * Tuya light scene (DP6). Cloud format: 1 byte scene id + 13 bytes per unit: speed (0-100), duration (0-100), mode,
 * H (0-360), S, V, B, T (0-1000), 16 bit BE.
 * Zigbee format (lightingColorCtrl command 0xF1): scene id, mode MSB bitmap (bit 0 = unit 1),
 * then 8 bytes per unit: [mode LSB:1|speed:7] [H bit 8:1|duration:7] [H 7..0] [S/V/B/T bits 9..8] [S] [V] [B] [T].
 */
export const lightScene = {
    encode: (scene: TuyaLightScene): Buffer => {
        if (scene.units.length < 1 || scene.units.length > 8) throw new Error("A scene needs 1-8 units");
        const clamp = (value: number, max: number) => Math.min(max, Math.max(0, Math.round(value)));
        const out = [scene.id & 0xff, 0];
        scene.units.forEach((unit, i) => {
            const mode = clamp(unit.mode, 3);
            const h = clamp(unit.h, 360);
            const s = clamp(unit.s, 1000);
            const v = clamp(unit.v, 1000);
            const b = clamp(unit.b, 1000);
            const t = clamp(unit.t, 1000);
            if (mode & 0b10) out[1] |= 1 << i;
            out.push(
                ((mode & 1) << 7) | clamp(unit.speed, 0x7f),
                (((h >> 8) & 1) << 7) | clamp(unit.duration, 0x7f),
                h & 0xff,
                ((s >> 8) << 6) | ((v >> 8) << 4) | ((b >> 8) << 2) | (t >> 8),
                s & 0xff,
                v & 0xff,
                b & 0xff,
                t & 0xff,
            );
        });
        return Buffer.from(out);
    },
    decode: (data: Buffer): TuyaLightScene | undefined => {
        if (data.length < 10 || (data.length - 2) % 8 !== 0) return undefined;
        const units: TuyaLightSceneUnit[] = [];
        for (let i = 0, o = 2; o < data.length; i++, o += 8) {
            const high = data[o + 3];
            units.push({
                mode: ((((data[1] >> i) & 1) << 1) | (data[o] >> 7)) as TuyaLightSceneMode,
                speed: data[o] & 0x7f,
                duration: data[o + 1] & 0x7f,
                h: ((data[o + 1] >> 7) << 8) | data[o + 2],
                s: (((high >> 6) & 3) << 8) | data[o + 4],
                v: (((high >> 4) & 3) << 8) | data[o + 5],
                b: (((high >> 2) & 3) << 8) | data[o + 6],
                t: ((high & 3) << 8) | data[o + 7],
            });
        }
        return {id: data[0], units};
    },
    fromCloudHex: (value: string): TuyaLightScene => {
        const hex = value.replace(/[^0-9a-fA-F]/g, "");
        if (hex.length < 28 || (hex.length - 2) % 26 !== 0) {
            throw new Error("Scene must be Tuya cloud hex: 1 byte id + 13 bytes per unit");
        }
        const buffer = Buffer.from(hex, "hex");
        const units: TuyaLightSceneUnit[] = [];
        for (let o = 1; o < buffer.length; o += 13) {
            units.push({
                speed: buffer[o],
                duration: buffer[o + 1],
                mode: buffer[o + 2] as TuyaLightSceneMode,
                h: buffer.readUInt16BE(o + 3),
                s: buffer.readUInt16BE(o + 5),
                v: buffer.readUInt16BE(o + 7),
                b: buffer.readUInt16BE(o + 9),
                t: buffer.readUInt16BE(o + 11),
            });
        }
        return {id: buffer[0], units};
    },
    toCloudHex: (scene: TuyaLightScene): string => {
        const parts = [Buffer.from([scene.id & 0xff])];
        for (const unit of scene.units) {
            const buffer = Buffer.alloc(13);
            buffer[0] = unit.speed;
            buffer[1] = unit.duration;
            buffer[2] = unit.mode;
            buffer.writeUInt16BE(unit.h, 3);
            buffer.writeUInt16BE(unit.s, 5);
            buffer.writeUInt16BE(unit.v, 7);
            buffer.writeUInt16BE(unit.b, 9);
            buffer.writeUInt16BE(unit.t, 11);
            parts.push(buffer);
        }
        return Buffer.concat(parts).toString("hex");
    },
};

const sceneColor = (h: number, mode: TuyaLightSceneMode, speed: number, duration = speed, v = 1000, s = 1000): TuyaLightSceneUnit => ({
    speed,
    duration,
    mode,
    h,
    s,
    v,
    b: 0,
    t: 0,
});
const sceneWhite = (b: number, t: number, mode: TuyaLightSceneMode, speed: number, duration = speed): TuyaLightSceneUnit => ({
    speed,
    duration,
    mode,
    h: 0,
    s: 0,
    v: 0,
    b,
    t,
});

const {Jump, Gradient} = TuyaLightSceneMode;
const whiteLightEffects: Record<string, TuyaLightSceneUnit[]> = {
    breathe_white: [sceneWhite(1000, 500, Gradient, 40), sceneWhite(30, 500, Gradient, 40)],
    warm_cold_fade: [sceneWhite(1000, 0, Gradient, 30), sceneWhite(1000, 1000, Gradient, 30)],
    candle_flicker: [
        sceneWhite(800, 0, Gradient, 80),
        sceneWhite(450, 0, Gradient, 80),
        sceneWhite(950, 60, Gradient, 80),
        sceneWhite(350, 0, Gradient, 80),
        sceneWhite(700, 30, Gradient, 80),
        sceneWhite(500, 0, Gradient, 80),
        sceneWhite(900, 0, Gradient, 80),
        sceneWhite(400, 20, Gradient, 80),
    ],
    flash_white: [sceneWhite(1000, 500, Jump, 90), sceneWhite(10, 500, Jump, 90)],
};

export const lightEffects: {white: Record<string, TuyaLightSceneUnit[]>; color: Record<string, TuyaLightSceneUnit[]>} = {
    white: whiteLightEffects,
    color: {
        ...whiteLightEffects,
        rainbow: [0, 60, 120, 180, 240, 300].map((h) => sceneColor(h, Gradient, 50)),
        rgb_fade: [0, 120, 240].map((h) => sceneColor(h, Gradient, 40)),
        rgb_jump: [0, 120, 240].map((h) => sceneColor(h, Jump, 70)),
        party: [0, 300, 60, 180, 30, 240, 120, 270].map((h) => sceneColor(h, Jump, 95)),
        sunset: [
            sceneColor(30, Gradient, 25),
            sceneColor(10, Gradient, 25, 25, 700),
            sceneColor(345, Gradient, 25, 25, 500),
            sceneColor(280, Gradient, 25, 25, 300),
        ],
        ocean: [sceneColor(200, Gradient, 25), sceneColor(225, Gradient, 25, 25, 600), sceneColor(180, Gradient, 25, 25, 900, 800)],
        fireplace: [
            sceneColor(20, Gradient, 80, 80, 1000),
            sceneColor(28, Gradient, 80, 80, 550),
            sceneColor(15, Gradient, 80, 80, 900),
            sceneColor(35, Gradient, 80, 80, 400),
            sceneColor(22, Gradient, 80, 80, 1000),
            sceneColor(12, Gradient, 80, 80, 650),
            sceneColor(30, Gradient, 80, 80, 850),
            sceneColor(18, Gradient, 80, 80, 450),
        ],
        police: [sceneColor(0, Jump, 100), sceneColor(240, Jump, 100)],
        breathe_color: [sceneColor(0, Gradient, 40), sceneColor(0, Gradient, 40, 40, 30)],
    },
};

const tuyaTz = {
    power_on_behavior_1: {
        key: ["power_on_behavior", "power_outage_memory"],
        convertSet: async (entity, key, value, meta) => {
            // Deprecated: remove power_outage_memory
            const moesStartUpOnOff = utils.getFromLookup(
                value,
                key === "power_on_behavior" ? {off: 0, on: 1, previous: 2} : {off: 0, on: 1, restore: 2},
            );
            await entity.write<"genOnOff", TuyaGenOnOff>("genOnOff", {moesStartUpOnOff});
            return {state: {[key]: value}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"genOnOff", TuyaGenOnOff>("genOnOff", ["moesStartUpOnOff"]);
        },
    } satisfies Tz.Converter,
    power_on_behavior_2: {
        key: ["power_on_behavior"],
        convertSet: async (entity, key, value, meta) => {
            const powerOnBehavior = utils.getFromLookup(value, {off: 0, on: 1, previous: 2});
            await entity.write<"manuSpecificTuya3", ManuSpecificTuya3>("manuSpecificTuya3", {powerOnBehavior});
            return {state: {[key]: value}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"manuSpecificTuya3", ManuSpecificTuya3>("manuSpecificTuya3", ["powerOnBehavior"]);
        },
    } satisfies Tz.Converter,
    switch_type: {
        key: ["switch_type"],
        convertSet: async (entity, key, value, meta) => {
            const switchType = utils.getFromLookup(value, {toggle: 0, state: 1, momentary: 2});
            await entity.write<"manuSpecificTuya3", ManuSpecificTuya3>("manuSpecificTuya3", {switchType}, {disableDefaultResponse: true});
            return {state: {[key]: value}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"manuSpecificTuya3", ManuSpecificTuya3>("manuSpecificTuya3", ["switchType"]);
        },
    } satisfies Tz.Converter,
    switch_type_curtain: {
        key: ["switch_type_curtain"],
        convertSet: async (entity, key, value, meta) => {
            const switchType = utils.getFromLookup(value, {"flip-switch": 0, "sync-switch": 1, "button-switch": 2, "button2-switch": 3});
            await entity.write<"manuSpecificTuya3", ManuSpecificTuya3>("manuSpecificTuya3", {switchType}, {disableDefaultResponse: true});
            return {state: {[key]: value}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"manuSpecificTuya3", ManuSpecificTuya3>("manuSpecificTuya3", ["switchType"]);
        },
    } satisfies Tz.Converter,
    switch_type_button: {
        key: ["switch_type_button"],
        convertSet: async (entity, key, value, meta) => {
            const switchType = utils.getFromLookup(value, {release: 0, press: 1});
            await entity.write<"manuSpecificTuya3", ManuSpecificTuya3>("manuSpecificTuya3", {switchType}, {disableDefaultResponse: true});
            return {state: {[key]: value}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"manuSpecificTuya3", ManuSpecificTuya3>("manuSpecificTuya3", ["switchType"]);
        },
    } satisfies Tz.Converter,
    backlight_indicator_mode_1: {
        key: ["backlight_mode", "indicator_mode"],
        convertSet: async (entity, key, value, meta) => {
            const tuyaBacklightMode = utils.getFromLookup(
                value,
                key === "backlight_mode" ? {low: 0, medium: 1, high: 2, off: 0, normal: 1, inverted: 2} : {off: 0, "off/on": 1, "on/off": 2, on: 3},
            );
            await entity.write<"genOnOff", TuyaGenOnOff>("genOnOff", {tuyaBacklightMode});
            return {state: {[key]: value}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"genOnOff", TuyaGenOnOff>("genOnOff", ["tuyaBacklightMode"]);
        },
    } satisfies Tz.Converter,
    backlight_indicator_mode_2: {
        key: ["backlight_mode"],
        convertSet: async (entity, key, value, meta) => {
            const tuyaBacklightSwitch = utils.getFromLookup(value, {off: 0, on: 1});
            await entity.write<"genOnOff", TuyaGenOnOff>("genOnOff", {tuyaBacklightSwitch});
            return {state: {[key]: value}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"genOnOff", TuyaGenOnOff>("genOnOff", ["tuyaBacklightSwitch"]);
        },
    } satisfies Tz.Converter,
    backlight_indicator_mode_none_relay_pos: {
        // In this mode, backlight and indicator are saperately controlled so we need two keys.
        // We use "tuyaBacklightSwitch" for backlight's on/off control and "tuyaBacklightMode" for indicator's none/relay/pos control.
        key: ["backlight_mode", "indicator_mode"],
        convertSet: async (entity, key, value, meta) => {
            const lookup = key === "backlight_mode" ? {off: 0, on: 1} : {none: 0, relay: 1, pos: 2};
            const result = utils.getFromLookup(value, lookup);

            if (key === "backlight_mode") {
                await entity.write<"genOnOff", TuyaGenOnOff>("genOnOff", {tuyaBacklightSwitch: result});
            } else {
                await entity.write<"genOnOff", TuyaGenOnOff>("genOnOff", {tuyaBacklightMode: result});
            }
            return {state: {[key]: value}};
        },
        convertGet: async (entity, key, meta) => {
            const attribute = key === "backlight_mode" ? "tuyaBacklightSwitch" : "tuyaBacklightMode";
            await entity.read<"genOnOff", TuyaGenOnOff>("genOnOff", [attribute]);
        },
    } satisfies Tz.Converter,
    child_lock: {
        key: ["child_lock"],
        convertSet: async (entity, key, value, meta) => {
            const v = utils.getFromLookup(value, {lock: true, unlock: false});
            await entity.write("genOnOff", {32768: {value: v, type: 0x10}});
        },
    } satisfies Tz.Converter,
    min_brightness_attribute: {
        key: ["min_brightness"],
        convertSet: async (entity, key, value, meta) => {
            const number = utils.toNumber(value, "min_brightness");
            const minValueHex = number.toString(16);
            const maxValueHex = "ff";
            const minMaxValue = Number.parseInt(`${minValueHex}${maxValueHex}`, 16);
            const payload = {64512: {value: minMaxValue, type: 0x21}};
            await entity.write("genLevelCtrl", payload, {disableDefaultResponse: true});
            return {state: {min_brightness: number}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read("genLevelCtrl", [0xfc00]);
        },
    } satisfies Tz.Converter,
    min_brightness_command: {
        key: ["min_brightness"],
        convertSet: async (entity, key, value, meta) => {
            utils.assertNumber(value, key);
            const payload = {minimum: value};
            await entity.command<"lightingColorCtrl", "tuyaSetMinimumBrightness", TuyaLightingColorCtrl>(
                "lightingColorCtrl",
                "tuyaSetMinimumBrightness",
                payload,
            );
            return {state: {min_brightness: value}};
        },
        // The response contains the value but as the data type, randomly
        // causing malformed messages
        // convertGet: async (entity, key, meta) => {
        //    await entity.read('lightingColorCtrl', [0xf102]);
        // },
    } satisfies Tz.Converter,
    color_power_on_behavior: {
        key: ["color_power_on_behavior"],
        convertSet: async (entity, key, value, meta) => {
            const v = utils.getFromLookup(value, {initial: 0, previous: 1, customized: 2});
            // H (0-360), S, V, brightness, color temperature (0-1000), 16 bit BE; customized stores the current state
            const data = Buffer.alloc(10);
            if (v === 2) {
                const brightness = Math.round(Math.max(10, Math.min(1000, (((meta.state.brightness as number) ?? 254) / 254) * 1000)));
                if (meta.state.color_mode === "hs" || meta.state.color_mode === "xy") {
                    const color = (meta.state.color ?? {}) as KeyValue;
                    data.writeUInt16BE(Math.round(Math.min(360, (color.hue as number) ?? 0)), 0);
                    data.writeUInt16BE(Math.round(Math.min(1000, ((color.saturation as number) ?? 100) * 10)), 2);
                    data.writeUInt16BE(brightness, 4);
                } else {
                    const mireds = Math.max(153, Math.min(500, (meta.state.color_temp as number) ?? 300));
                    data.writeUInt16BE(brightness, 6);
                    data.writeUInt16BE(Math.round(((500 - mireds) / (500 - 153)) * 1000), 8);
                }
            }
            await entity.command<"lightingColorCtrl", "tuyaOnStartUp", TuyaLightingColorCtrl>("lightingColorCtrl", "tuyaOnStartUp", {
                mode: v * 256,
                data: [...data],
            });
            return {state: {color_power_on_behavior: value}};
        },
    } satisfies Tz.Converter,
    datapoints: {
        convertSet: async (entity, key, value, meta) => {
            // A set converter is only called once; therefore we need to loop
            const state: KeyValue = {};
            if (Array.isArray(meta.mapped)) throw new Error("Not supported for groups");
            const datapoints = meta.mapped.meta?.tuyaDatapoints;
            if (!datapoints) throw new Error("No datapoints map defined");
            for (const [attr, value] of Object.entries(meta.message)) {
                const convertedKey: string =
                    meta.mapped.meta.multiEndpoint && meta.endpoint_name && !attr.startsWith(`${key}_`) ? `${attr}_${meta.endpoint_name}` : attr;
                const dpEntry = datapoints.find((d) => d[1] === convertedKey);
                if (!dpEntry?.[1] || !dpEntry?.[2].to) {
                    throw new Error(`No datapoint defined for '${attr}'`);
                }
                if (dpEntry[3]?.skip?.(meta)) continue;
                const dpId = dpEntry[0];
                const convertedValue = await dpEntry[2].to(value, meta);
                const sendCommand = utils.getMetaValue(entity, meta.mapped, "tuyaSendCommand", undefined, "dataRequest");
                if (convertedValue === undefined) {
                    // conversion done inside converter, ignore.
                } else if (typeof convertedValue === "boolean") {
                    await sendDataPointBool(entity, dpId, convertedValue, sendCommand, 1);
                } else if (typeof convertedValue === "number") {
                    await sendDataPointValue(entity, dpId, convertedValue, sendCommand, 1);
                } else if (typeof convertedValue === "string") {
                    await sendDataPointStringBuffer(entity, dpId, convertedValue, sendCommand, 1);
                } else if (Array.isArray(convertedValue)) {
                    await sendDataPointRaw(entity, dpId, Buffer.from(convertedValue), sendCommand, 1);
                } else if (convertedValue instanceof Enum) {
                    await sendDataPointEnum(entity, dpId, convertedValue.valueOf(), sendCommand, 1);
                } else if (convertedValue instanceof Bitmap) {
                    await sendDataPointBitmap(entity, dpId, convertedValue.valueOf(), sendCommand, 1);
                } else {
                    throw new Error(`Don't know how to send type '${typeof convertedValue}'`);
                }

                if (dpEntry[3] && dpEntry[3].optimistic === false) continue;

                state[attr] = value;
            }
            return {state};
        },
    } satisfies Tz.Converter,
    do_not_disturb: {
        key: ["do_not_disturb"],
        convertSet: async (entity, key, value, meta) => {
            await entity.command<"lightingColorCtrl", "tuyaDoNotDisturb", TuyaLightingColorCtrl>("lightingColorCtrl", "tuyaDoNotDisturb", {
                enable: value ? 1 : 0,
            });
            return {state: {do_not_disturb: value}};
        },
    } satisfies Tz.Converter,
    on_off_countdown: {
        // Note: This is the Tuya on-off countdown feature documented for switches and smart plugs
        //       using the Zigbee 'onWithTimedOff' command in a non-standard way.
        //       There is also an alternative on-off countdown implementation mostly for for Tuya Lighting
        //       products that uses private commands and attributes. However, those devices should also
        //       provide datapoints so there is little reason to provide support.
        key: ["state", "countdown"],
        convertSet: async (entity, key, value, meta) => {
            const state =
                meta.message.state != null ? (utils.isString(meta.message.state) ? meta.message.state.toLowerCase() : undefined) : undefined;
            const countdown = meta.message.countdown != null ? (meta.message.countdown as number) : undefined;
            const result: KeyValue = {};
            if (countdown !== undefined) {
                // OnTime is a 16bit register and so might very well work up to 0xFFFF seconds but
                // the Tuya documentation says that the maximum is 43200 (so 12 hours).
                if (!Number.isInteger(countdown) || countdown < 0 || countdown > 12 * 3600) {
                    throw new Error("countdown must be an integer between 1 and 43200 (12 hours) or 0 to cancel");
                }
            }
            // The order of the commands matters because 'on/off/toggle' cancels 'onWithTimedOff'.
            if (state !== undefined) {
                utils.validateValue(state, ["toggle", "off", "on"]);
                await entity.command("genOnOff", state as "toggle" | "off" | "on", {}, utils.getOptions(meta.mapped, entity));
                if (state === "toggle") {
                    const currentState = meta.state[`state${meta.endpoint_name ? `_${meta.endpoint_name}` : ""}`];
                    if (currentState) {
                        result.state = currentState === "OFF" ? "ON" : "OFF";
                    }
                } else {
                    result.state = state.toUpperCase();
                }
                // A side effect of setting the state is to cancel any running coundown.
                result.countdown = 0;
            }
            if (countdown !== undefined) {
                // offwaittime is probably not used but according to the Tuya documentation, it should
                // be set to the same value than ontime.
                await entity.command(
                    "genOnOff",
                    "onWithTimedOff",
                    {ctrlbits: 0, ontime: countdown, offwaittime: countdown},
                    utils.getOptions(meta.mapped, entity),
                );
                if (result.state !== undefined) {
                    result.countdown = countdown;
                }
            }
            return {state: result};
        },
        convertGet: async (entity, key, meta) => {
            if (key === "state") {
                await entity.read("genOnOff", ["onOff"]);
            } else if (key === "countdown") {
                await entity.read("genOnOff", ["onTime"]);
            }
        },
    } satisfies Tz.Converter,
    inchingSwitch: {
        key: ["inching_control_set"],
        convertSet: async (entity, key, value, meta) => {
            const endpoint = meta.device.getEndpoint(1);
            await endpoint.command<"manuSpecificTuya4", "setInchingSwitch", Tuya4>(
                "manuSpecificTuya4",
                "setInchingSwitch",
                // The wire payload is the ASCII base64 string, not the decoded records.
                {payload: Buffer.from(valueConverter.inchingSwitch.to(value), "ascii")},
                utils.getOptions(meta.mapped, endpoint),
            );

            return {state: {inching_control_set: value}};
        },
    } satisfies Tz.Converter,
    cover_calibration: {
        key: [
            "calibration",
            "calibration_to_open",
            "calibration_to_close",
            "calibration_time",
            "calibration_time_to_open",
            "calibration_time_to_close",
        ],
        convertSet: async (entity, key, value, meta) => {
            if (key.startsWith("calibration_time")) {
                utils.assertNumber(value, key);
                const calibration_time = value * 10;
                if (key === "calibration_time" || key === "calibration_time_to_open") {
                    await entity.write<"closuresWindowCovering", TuyaClosuresWindowCovering>("closuresWindowCovering", {
                        moesCalibrationTime: calibration_time,
                    });
                } else if (key === "calibration_time_to_close") {
                    await meta.device.getEndpoint(2).write<"closuresWindowCovering", TuyaClosuresWindowCovering>("closuresWindowCovering", {
                        moesCalibrationTime: calibration_time,
                    });
                }
                return {state: {[key]: value}};
            }

            utils.assertString(value, key);
            const lookup = {ON: 0, OFF: 1};
            value = value.toUpperCase();
            const calibration = utils.getFromLookup(value, lookup);
            if (key === "calibration" || key === "calibration_to_open") {
                await entity.write<"closuresWindowCovering", TuyaClosuresWindowCovering>("closuresWindowCovering", {tuyaCalibration: calibration});
            } else if (key === "calibration_to_close") {
                await meta.device
                    .getEndpoint(2)
                    .write<"closuresWindowCovering", TuyaClosuresWindowCovering>("closuresWindowCovering", {tuyaCalibration: calibration});
            }
            return {state: {[key]: value}};
        },
        convertGet: async (entity, key, meta) => {
            if (key === "calibration" || key === "calibration_to_open") {
                await entity.read<"closuresWindowCovering", TuyaClosuresWindowCovering>("closuresWindowCovering", ["tuyaCalibration"]);
            } else if (key === "calibration_to_close") {
                await meta.device
                    .getEndpoint(2)
                    .read<"closuresWindowCovering", TuyaClosuresWindowCovering>("closuresWindowCovering", ["tuyaCalibration"]);
            } else if (key === "calibration_time" || key === "calibration_time_to_open") {
                await entity.read<"closuresWindowCovering", TuyaClosuresWindowCovering>("closuresWindowCovering", ["moesCalibrationTime"]);
            } else if (key === "calibration_time_to_close") {
                await meta.device
                    .getEndpoint(2)
                    .read<"closuresWindowCovering", TuyaClosuresWindowCovering>("closuresWindowCovering", ["moesCalibrationTime"]);
            }
        },
    } satisfies Tz.Converter,
    operation_mode: {
        key: ["operation_mode"],
        convertSet: async (entity, key, value, meta) => {
            // modes:
            // 0 - 'command' mode. keys send commands. useful for group control
            // 1 - 'event' mode. keys send events. useful for handling
            utils.assertString(value, key);
            const endpoint = meta.device.getEndpoint(1);
            await endpoint.write<"genOnOff", TuyaGenOnOff>("genOnOff", {tuyaOperationMode: utils.getFromLookup(value, {command: 0, event: 1})});
            return {state: {operation_mode: value.toLowerCase()}};
        },
        convertGet: async (entity, key, meta) => {
            const endpoint = meta.device.getEndpoint(1);
            await endpoint.read<"genOnOff", TuyaGenOnOff>("genOnOff", ["tuyaOperationMode"]);
        },
    } satisfies Tz.Converter,
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    TS110E_onoff_brightness: {
        key: ["state", "brightness"],
        convertSet: async (entity, key, value, meta) => {
            const {message, state} = meta;
            const brightnessKey =
                Object.keys(state).find((k) => k.startsWith("brightness_l")) && "ID" in entity ? `brightness_l${entity.ID}` : "brightness";
            const stateKey = Object.keys(state).find((k) => k.startsWith("state_l")) && "ID" in entity ? `state_l${entity.ID}` : "state";
            if (message.state === "OFF" || (message.state != null && message.brightness == null)) {
                return await tz.on_off.convertSet(entity, key, value, meta);
            }
            if (message.brightness != null) {
                // If state includes brightness assume we need to use a custom lookup
                const brightness = utils.toNumber(message.brightness, "brightness");
                // we allow at most 1 incase its a rounding/ float precision issue
                const brightnessUnchanged =
                    Math.abs(utils.mapNumberRange(brightness, 0, 254, 0, 254) - utils.toNumber(state[brightnessKey], "brightness")) <= 1;
                // if the brightness is unchanged then we need to force it on due to weirdness with moveToLevelTuya
                if (state[stateKey] === "OFF" && brightnessUnchanged) {
                    await entity.command("genOnOff", "on", {}, utils.getOptions(meta.mapped, entity));
                } else {
                    const level = utils.mapNumberRange(brightness, 0, 254, 0, 1000);

                    // set brightness
                    await entity.command<"genLevelCtrl", "moveToLevelTuya", TuyaGenLevelCtrl>(
                        "genLevelCtrl",
                        "moveToLevelTuya",
                        {level, transtime: 100},
                        utils.getOptions(meta.mapped, entity),
                    );
                }

                return {state: {state: "ON", brightness}};
            }
        },
        convertGet: async (entity, key, meta) => {
            if (key === "state") await tz.on_off.convertGet(entity, key, meta);
            if (key === "brightness") await entity.read("genLevelCtrl", [61440]);
        },
    } satisfies Tz.Converter,
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    TS110E_options: {
        key: ["min_brightness", "max_brightness", "light_type", "switch_type"],
        convertSet: async (entity, key, value, meta) => {
            let payload = null;
            if (key === "min_brightness" || key === "max_brightness") {
                const id = key === "min_brightness" ? 64515 : 64516;
                payload = {[id]: {value: utils.mapNumberRange(utils.toNumber(value, key), 1, 255, 0, 1000), type: 0x21}};
            } else if (key === "light_type" || key === "switch_type") {
                utils.assertString(value, "light_type/switch_type");
                const lookup: KeyValue = key === "light_type" ? {led: 0, incandescent: 1, halogen: 2} : {momentary: 0, toggle: 1, state: 2};
                payload = {64514: {value: lookup[value], type: 0x20}};
            }
            await entity.write("genLevelCtrl", payload, utils.getOptions(meta.mapped, entity));
            return {state: {[key]: value}};
        },
        convertGet: async (entity, key, meta) => {
            let id = null;
            if (key === "min_brightness") id = 64515;
            if (key === "max_brightness") id = 64516;
            if (key === "light_type" || key === "switch_type") id = 64514;
            await entity.read("genLevelCtrl", [id]);
        },
    } satisfies Tz.Converter,
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    TS110E_light_onoff_brightness: {
        ...tz.light_onoff_brightness,
        convertSet: async (entity, key, value, meta) => {
            const {message} = meta;
            if (message.state === "ON" || (typeof message.brightness === "number" && message.brightness > 1)) {
                // Does not turn off with physical press when turned on with just moveToLevelWithOnOff, required on before.
                // https://github.com/Koenkk/zigbee2mqtt/issues/15902#issuecomment-1382848150
                await entity.command("genOnOff", "on", {}, utils.getOptions(meta.mapped, entity));
            }
            return await tz.light_onoff_brightness.convertSet(entity, key, value, meta);
        },
    } satisfies Tz.Converter,
    cover_reversal: {
        key: ["motor_reversal"],
        convertSet: async (entity, key, value, meta) => {
            utils.assertString(value, key);
            const lookup = {ON: 1, OFF: 0};
            value = value.toUpperCase();
            const reversal = utils.getFromLookup(value, lookup);
            await entity.write<"closuresWindowCovering", TuyaClosuresWindowCovering>("closuresWindowCovering", {tuyaMotorReversal: reversal});
            return {state: {motor_reversal: value}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"closuresWindowCovering", TuyaClosuresWindowCovering>("closuresWindowCovering", ["tuyaMotorReversal"]);
        },
    } satisfies Tz.Converter,
    moes_cover_calibration: {
        key: ["calibration_time"],
        convertSet: async (entity, key, value, meta) => {
            utils.assertNumber(value);
            const calibration = value * 10;
            await entity.write<"closuresWindowCovering", TuyaClosuresWindowCovering>("closuresWindowCovering", {moesCalibrationTime: calibration});
            return {state: {calibration_time: value}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"closuresWindowCovering", TuyaClosuresWindowCovering>("closuresWindowCovering", ["moesCalibrationTime"]);
        },
    } satisfies Tz.Converter,
    led_control: {
        key: ["brightness", "color", "color_temp"],
        options: [exposes.options.color_sync()],
        convertSet: async (entity, key, value, meta) => {
            const colorTempInMireds = utils.getMetaValue(entity, meta.mapped, "tuyaColorTempInMireds", "allEqual", false);
            if (
                key === "brightness" &&
                meta.state.color_mode === constants.colorModeLookup[2] &&
                meta.message.color == null &&
                meta.message.color_temp == null
            ) {
                const level = Number(value);

                await entity.command(
                    "genLevelCtrl",
                    "moveToLevel",
                    {level, transtime: 0, optionsMask: 0, optionsOverride: 0},
                    utils.getOptions(meta.mapped, entity),
                );

                globalStore.putValue(entity, "brightness", level);

                return {state: {brightness: level}};
            }

            if (key === "brightness" && utils.isNumber(meta.message.color_temp)) {
                const level = Number(value);

                await entity.command<"lightingColorCtrl", "tuyaRgbMode", TuyaLightingColorCtrl>("lightingColorCtrl", "tuyaRgbMode", {enable: 0});
                await entity.command(
                    "lightingColorCtrl",
                    "moveToColorTemp",
                    {
                        colortemp: colorTempInMireds ? meta.message.color_temp : utils.mapNumberRange(meta.message.color_temp, 500, 154, 0, 254),
                        transtime: 0,
                        optionsMask: 0,
                        optionsOverride: 0,
                    },
                    utils.getOptions(meta.mapped, entity),
                );
                await entity.command(
                    "genLevelCtrl",
                    "moveToLevel",
                    {level, transtime: 0, optionsMask: 0, optionsOverride: 0},
                    utils.getOptions(meta.mapped, entity),
                );

                globalStore.putValue(entity, "brightness", level);

                const newState = {
                    brightness: level,
                    color_mode: constants.colorModeLookup[2],
                    color_temp: meta.message.color_temp,
                };

                return {state: libColor.syncColorState(newState, meta.state, entity, meta.options)};
            }

            if (key === "color_temp") {
                utils.assertNumber(value, key);
                const level = globalStore.getValue(entity, "brightness") || 100;

                await entity.command<"lightingColorCtrl", "tuyaRgbMode", TuyaLightingColorCtrl>("lightingColorCtrl", "tuyaRgbMode", {enable: 0});
                await entity.command(
                    "lightingColorCtrl",
                    "moveToColorTemp",
                    {
                        colortemp: colorTempInMireds ? value : utils.mapNumberRange(value, 500, 154, 0, 254),
                        transtime: 0,
                        optionsMask: 0,
                        optionsOverride: 0,
                    },
                    utils.getOptions(meta.mapped, entity),
                );
                await entity.command(
                    "genLevelCtrl",
                    "moveToLevel",
                    {level, transtime: 0, optionsMask: 0, optionsOverride: 0},
                    utils.getOptions(meta.mapped, entity),
                );

                const newState = {
                    brightness: level,
                    color_mode: constants.colorModeLookup[2],
                    color_temp: value,
                };

                return {state: libColor.syncColorState(newState, meta.state, entity, meta.options)};
            }

            const zclData = {
                brightness: globalStore.getValue(entity, "brightness") || 100,
                // @ts-expect-error ignore
                hue: utils.mapNumberRange(meta.state.color.h, 0, 360, 0, 254) || 100,
                // @ts-expect-error ignore
                saturation: utils.mapNumberRange(meta.state.color.s, 0, 100, 0, 254) || 100,
                transtime: 0,
            };

            if (utils.isObject(value)) {
                if (value.h) {
                    zclData.hue = utils.mapNumberRange(value.h, 0, 360, 0, 254);
                }
                if (value.hue) {
                    zclData.hue = utils.mapNumberRange(value.hue, 0, 360, 0, 254);
                }
                if (value.s) {
                    zclData.saturation = utils.mapNumberRange(value.s, 0, 100, 0, 254);
                }
                if (value.saturation) {
                    zclData.saturation = utils.mapNumberRange(value.saturation, 0, 100, 0, 254);
                }
                if (value.b) {
                    zclData.brightness = Number(value.b);
                }
                if (value.brightness) {
                    zclData.brightness = Number(value.brightness);
                }
                if (typeof value === "number") {
                    zclData.brightness = value;
                }
            }

            if (meta.message.color != null) {
                if (utils.isObject(meta.message.color)) {
                    if (meta.message.color.h) {
                        zclData.hue = utils.mapNumberRange(meta.message.color.h, 0, 360, 0, 254);
                    }
                    if (meta.message.color.s) {
                        zclData.saturation = utils.mapNumberRange(meta.message.color.s, 0, 100, 0, 254);
                    }
                    if (meta.message.color.b) {
                        zclData.brightness = Number(meta.message.color.b);
                    }
                    if (meta.message.color.brightness) {
                        zclData.brightness = Number(meta.message.color.brightness);
                    }
                }
            }

            await entity.command<"lightingColorCtrl", "tuyaRgbMode", TuyaLightingColorCtrl>("lightingColorCtrl", "tuyaRgbMode", {enable: 1});
            await entity.command<"lightingColorCtrl", "tuyaMoveToHueAndSaturationBrightness", TuyaLightingColorCtrl>(
                "lightingColorCtrl",
                "tuyaMoveToHueAndSaturationBrightness",
                zclData,
                utils.getOptions(meta.mapped, entity),
            );

            globalStore.putValue(entity, "brightness", zclData.brightness);

            const newState = {
                brightness: zclData.brightness,
                color: {
                    h: utils.mapNumberRange(zclData.hue, 0, 254, 0, 360),
                    hue: utils.mapNumberRange(zclData.hue, 0, 254, 0, 360),
                    s: utils.mapNumberRange(zclData.saturation, 0, 254, 0, 100),
                    saturation: utils.mapNumberRange(zclData.saturation, 0, 254, 0, 100),
                },
                color_mode: constants.colorModeLookup[0],
            };

            return {state: libColor.syncColorState(newState, meta.state, entity, meta.options)};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read<"lightingColorCtrl", TuyaLightingColorCtrl>("lightingColorCtrl", [
                "currentHue",
                "currentSaturation",
                "tuyaBrightness",
                "tuyaRgbMode",
                "colorTemperature",
            ]);
        },
    } satisfies Tz.Converter,
    relay_din_led_indicator: {
        key: ["indicator_mode"],
        convertSet: async (entity, key, value, meta) => {
            utils.assertString(value, key);
            value = value.toLowerCase();
            const lookup = {off: 0x00, on_off: 0x01, off_on: 0x02};
            const payload = utils.getFromLookup(value, lookup);
            await entity.write("genOnOff", {32769: {value: payload, type: 0x30}});
            return {state: {indicator_mode: value}};
        },
    } satisfies Tz.Converter,
    led_controller: {
        key: ["state", "color"],
        convertSet: async (entity, key, value, meta) => {
            if (key === "state") {
                utils.assertString(value, key);
                if (value.toLowerCase() === "off") {
                    await entity.command("genOnOff", "offWithEffect", {effectid: 0x01, effectvariant: 0x01}, utils.getOptions(meta.mapped, entity));
                } else {
                    await entity.command(
                        "genLevelCtrl",
                        "moveToLevelWithOnOff",
                        {level: 255, transtime: 0, optionsMask: 0, optionsOverride: 0},
                        utils.getOptions(meta.mapped, entity),
                    );
                }
                return {state: {state: value.toUpperCase()}};
            }
            if (key === "color") {
                utils.assertObject(value);
                const hue = utils.mapNumberRange(value.h, 0, 360, 0, 254);
                const saturation = utils.mapNumberRange(value.s, 0, 100, 0, 254);
                const transtime = 0;
                const direction = 0;

                await entity.command(
                    "lightingColorCtrl",
                    "moveToHue",
                    {hue, transtime, direction, optionsMask: 0, optionsOverride: 0},
                    utils.getOptions(meta.mapped, entity),
                );
                await entity.command(
                    "lightingColorCtrl",
                    "moveToSaturation",
                    {saturation, transtime, optionsMask: 0, optionsOverride: 0},
                    utils.getOptions(meta.mapped, entity),
                );
            }
        },
        convertGet: async (entity, key, meta) => {
            if (key === "state") {
                await entity.read("genOnOff", ["onOff"]);
            } else if (key === "color") {
                await entity.read("lightingColorCtrl", ["currentHue", "currentSaturation"]);
            }
        },
    } satisfies Tz.Converter,
    ts0216_duration: {
        key: ["duration"],
        convertSet: async (entity, key, value, meta) => {
            await entity.write("ssIasWd", {maxDuration: value as number});
        },
        convertGet: async (entity, key, meta) => {
            await entity.read("ssIasWd", ["maxDuration"]);
        },
    } satisfies Tz.Converter,
    ts0216_volume: {
        key: ["volume"],
        convertSet: async (entity, key, value, meta) => {
            utils.assertNumber(value);

            if (["_TYZB01_sbpc1zrb"].includes(meta.device.manufacturerName)) {
                const volume = value === 0 ? 0 : utils.mapNumberRange(value, 1, 100, 100, 33);
                await entity.write("ssIasWd", {2: {value: volume, type: 0x20}});
                return;
            }

            await entity.write("ssIasWd", {2: {value: utils.mapNumberRange(value, 0, 100, 100, 10), type: 0x20}});
        },
        convertGet: async (entity, key, meta) => {
            await entity.read("ssIasWd", [0x0002]);
        },
    } satisfies Tz.Converter,
    ts0216_alarm: {
        key: ["alarm"],
        convertSet: async (entity, key, value, meta) => {
            const info = value ? (2 << 4) + (1 << 2) + 0 : 0;

            await entity.command(
                "ssIasWd",
                "startWarning",
                {startwarninginfo: info, warningduration: 0, strobedutycycle: 0, strobelevel: 3},
                utils.getOptions(meta.mapped, entity),
            );
        },
    } satisfies Tz.Converter,
};

export {tuyaTz as tz};

const tuyaFz = {
    brightness: {
        cluster: "genLevelCtrl",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            if (msg.data["61440"] !== undefined) {
                const property = utils.postfixWithEndpointName("brightness", msg, model, meta);
                return {[property]: utils.mapNumberRange(msg.data["61440"] as number, 0, 1000, 0, 255)};
            }
        },
    } satisfies Fz.Converter<"genLevelCtrl", undefined, ["attributeReport", "readResponse"]>,
    power_on_behavior_1: {
        cluster: "genOnOff",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            if (msg.data.moesStartUpOnOff !== undefined) {
                const lookup: KeyValue = {0: "off", 1: "on", 2: "previous"};
                const property = utils.postfixWithEndpointName("power_on_behavior", msg, model, meta);
                return {[property]: lookup[msg.data.moesStartUpOnOff]};
            }
        },
    } satisfies Fz.Converter<"genOnOff", TuyaGenOnOff, ["attributeReport", "readResponse"]>,
    power_on_behavior_1_global: {
        // Same as `power_on_behavior_1`, but never postfixed: the attribute is global for all gangs (only on endpoint 1)
        cluster: "genOnOff",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            if (msg.data.moesStartUpOnOff !== undefined) {
                const lookup: KeyValue = {0: "off", 1: "on", 2: "previous"};
                return {power_on_behavior: lookup[msg.data.moesStartUpOnOff]};
            }
        },
    } satisfies Fz.Converter<"genOnOff", TuyaGenOnOff, ["attributeReport", "readResponse"]>,
    power_on_behavior_2: {
        cluster: "manuSpecificTuya3",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            const attribute = "powerOnBehavior";
            const lookup: KeyValue = {0: "off", 1: "on", 2: "previous"};
            if (msg.data[attribute] !== undefined) {
                const property = utils.postfixWithEndpointName("power_on_behavior", msg, model, meta);
                return {[property]: lookup[msg.data[attribute]]};
            }
        },
    } satisfies Fz.Converter<"manuSpecificTuya3", ManuSpecificTuya3, ["attributeReport", "readResponse"]>,
    power_outage_memory: {
        cluster: "genOnOff",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            if (msg.data.moesStartUpOnOff !== undefined) {
                const lookup: KeyValue = {0: "off", 1: "on", 2: "restore"};
                const property = utils.postfixWithEndpointName("power_outage_memory", msg, model, meta);
                return {[property]: lookup[msg.data.moesStartUpOnOff]};
            }
        },
    } satisfies Fz.Converter<"genOnOff", TuyaGenOnOff, ["attributeReport", "readResponse"]>,
    switch_type: {
        cluster: "manuSpecificTuya3",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            if (msg.data.switchType !== undefined) {
                const lookup: KeyValue = {0: "toggle", 1: "state", 2: "momentary"};
                utils.assertNumber(msg.data.switchType);
                return {switch_type: lookup[msg.data.switchType]};
            }
        },
    } satisfies Fz.Converter<"manuSpecificTuya3", ManuSpecificTuya3, ["attributeReport", "readResponse"]>,
    switch_type_curtain: {
        cluster: "manuSpecificTuya3",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            if (msg.data.switchType !== undefined) {
                const lookup: KeyValue = {0: "flip-switch", 1: "sync-switch", 2: "button-switch", 3: "button2-switch"};
                utils.assertNumber(msg.data.switchType);
                return {switch_type_curtain: lookup[msg.data.switchType]};
            }
        },
    } satisfies Fz.Converter<"manuSpecificTuya3", ManuSpecificTuya3, ["attributeReport", "readResponse"]>,
    switch_type_button: {
        cluster: "manuSpecificTuya3",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            if (msg.data.switchType !== undefined) {
                const lookup: KeyValue = {0: "release", 1: "press"};
                utils.assertNumber(msg.data.switchType);
                return {switch_type_button: lookup[msg.data.switchType]};
            }
        },
    } satisfies Fz.Converter<"manuSpecificTuya3", ManuSpecificTuya3, ["attributeReport", "readResponse"]>,
    backlight_mode_low_medium_high: {
        cluster: "genOnOff",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            if (msg.data.tuyaBacklightMode !== undefined) {
                const value = msg.data.tuyaBacklightMode;
                const backlightLookup: KeyValue = {0: "low", 1: "medium", 2: "high"};
                return {backlight_mode: backlightLookup[value]};
            }
        },
    } satisfies Fz.Converter<"genOnOff", TuyaGenOnOff, ["attributeReport", "readResponse"]>,
    backlight_mode_off_normal_inverted: {
        cluster: "genOnOff",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            if (msg.data.tuyaBacklightMode !== undefined) {
                return {backlight_mode: utils.getFromLookup(msg.data.tuyaBacklightMode, {0: "off", 1: "normal", 2: "inverted"})};
            }
        },
    } satisfies Fz.Converter<"genOnOff", TuyaGenOnOff, ["attributeReport", "readResponse"]>,
    backlight_mode_off_on: {
        cluster: "genOnOff",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            if (msg.data.tuyaBacklightSwitch !== undefined) {
                return {backlight_mode: utils.getFromLookup(msg.data.tuyaBacklightSwitch, {0: "OFF", 1: "ON"})};
            }
        },
    } satisfies Fz.Converter<"genOnOff", TuyaGenOnOff, ["attributeReport", "readResponse"]>,
    indicator_mode: {
        cluster: "genOnOff",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            if (msg.data.tuyaBacklightMode !== undefined) {
                return {indicator_mode: utils.getFromLookup(msg.data.tuyaBacklightMode, {0: "off", 1: "off/on", 2: "on/off", 3: "on"})};
            }
        },
    } satisfies Fz.Converter<"genOnOff", TuyaGenOnOff, ["attributeReport", "readResponse"]>,
    indicator_mode_none_relay_pos: {
        cluster: "genOnOff",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            if (msg.data.tuyaBacklightMode !== undefined) {
                return {indicator_mode: utils.getFromLookup(msg.data.tuyaBacklightMode, {0: "none", 1: "relay", 2: "pos"})};
            }
        },
    } satisfies Fz.Converter<"genOnOff", TuyaGenOnOff, ["attributeReport", "readResponse"]>,
    child_lock: {
        cluster: "genOnOff",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            if (msg.data["32768"] !== undefined) {
                const value = msg.data["32768"];
                return {child_lock: value ? "LOCK" : "UNLOCK"};
            }
        },
    } satisfies Fz.Converter<"genOnOff", undefined, ["attributeReport", "readResponse"]>,
    min_brightness_attribute: {
        cluster: "genLevelCtrl",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            if (msg.data[0xfc00] !== undefined) {
                const property = utils.postfixWithEndpointName("min_brightness", msg, model, meta);
                const value = Number.parseInt((msg.data[0xfc00] as number).toString(16).slice(0, 2), 16);
                return {[property]: value};
            }
        },
    } satisfies Fz.Converter<"genLevelCtrl", undefined, ["attributeReport", "readResponse"]>,
    datapoints: {
        cluster: "manuSpecificTuya",
        type: ["commandDataResponse", "commandDataReport", "commandDataReportAlt", "commandActiveStatusReport", "commandActiveStatusReportAlt"],
        convert: (model, msg, publish, options, meta) => {
            if (utils.hasAlreadyProcessedMessage(msg, model)) return;
            const result: KeyValue = {};
            if (!model.meta?.tuyaDatapoints) throw new Error("No datapoints map defined");
            const datapoints = model.meta.tuyaDatapoints;
            for (const dpValue of msg.data.dpValues) {
                const dpId = dpValue.dp;
                const dpEntry = datapoints.find((d) => d[0] === dpId);
                const value = getDataValue(dpValue);
                if (dpEntry?.[2]?.from) {
                    if (dpEntry[1]) {
                        result[dpEntry[1]] = dpEntry[2].from(value, meta, options, publish, msg);
                    } else {
                        Object.assign(result, {...(dpEntry[2].from(value, meta, options, publish, msg) as KeyValue), ...result});
                    }
                } else {
                    logger.debug(`Datapoint ${dpId} not defined for '${meta.device.manufacturerName}' with value ${value}`, NS);
                }
            }
            return result;
        },
    } satisfies Fz.Converter<
        "manuSpecificTuya",
        undefined,
        ["commandDataResponse", "commandDataReport", "commandDataReportAlt", "commandActiveStatusReport", "commandActiveStatusReportAlt"]
    >,
    on_off_action: {
        cluster: "genOnOff",
        type: "commandTuyaAction",
        convert: (model, msg, publish, options, meta) => {
            if (utils.hasAlreadyProcessedMessage(msg, model, msg.data[0] as number | undefined)) return;
            const clickMapping: KeyValueNumberString = {0: "single", 1: "double", 2: "hold"};
            const buttonMapping: KeyValueNumberString = {1: "1", 2: "2", 3: "3", 4: "4", 5: "5", 6: "6", 7: "7", 8: "8"};
            // TS004F has single endpoint, TS0041A/TS0041 can have multiple but have just one button
            const button =
                msg.device.endpoints.length === 1 || ["TS0041A", "TS0041"].includes(msg.device.modelID) ? "" : `${buttonMapping[msg.endpoint.ID]}_`;
            return {action: `${button}${clickMapping[msg.data.value]}`};
        },
    } satisfies Fz.Converter<"genOnOff", TuyaGenOnOff, "commandTuyaAction">,
    on_off_countdown: {
        // While a countdown is in progress, the device will report onTime at all multiples of 60.
        // More reportings can be configured for 'onTime` but they will happen independently of
        // the builtin 60s reporting.
        cluster: "genOnOff",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            if (msg.data.onTime !== undefined) {
                const payload: KeyValue = {};
                const property = utils.postfixWithEndpointName("countdown", msg, model, meta);
                const countdown = msg.data.onTime;
                payload[property] = countdown;
                return payload;
            }
        },
    } satisfies Fz.Converter<"genOnOff", undefined, ["attributeReport", "readResponse"]>,
    inchingSwitch: {
        cluster: "manuSpecificTuya4",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            // Some firmware returns an empty attribute instead of its settings.
            if (msg.data.inching) {
                return {inching_control_set: valueConverter.inchingSwitch.from(msg.data.inching)};
            }
        },
    } satisfies Fz.Converter<"manuSpecificTuya4", Tuya4, ["attributeReport", "readResponse"]>,
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    TS011F_electrical_measurement: {
        ...fz.electrical_measurement,
        convert: (model, msg, publish, options, meta) => {
            const result = (fz.electrical_measurement.convert(model, msg, publish, options, meta) as KeyValueAny) ?? {};
            const lookup: KeyValueString = {
                power: "activePower",
                current: "rmsCurrent",
                voltage: "rmsVoltage",
            };

            // Wait 5 seconds before reporting a 0 value as this could be an invalid measurement.
            // https://github.com/Koenkk/zigbee2mqtt/issues/16709#issuecomment-1509599046
            if (result) {
                for (const key of ["power", "current", "voltage"]) {
                    if (key in result) {
                        const value = result[key];
                        clearTimeout(globalStore.getValue(msg.endpoint, key));
                        if (value === 0) {
                            const configuredReporting = msg.endpoint.configuredReportings.find(
                                (c) => c.cluster.name === "haElectricalMeasurement" && c.attribute.name === lookup[key],
                            );
                            const time = (configuredReporting ? configuredReporting.minimumReportInterval : 5) * 2 + 1;
                            const timer = setTimeout(() => {
                                const payload = {[key]: value};
                                // Device takes a lot of time to report power 0 in some cases. When current == 0 we can assume power == 0
                                // https://github.com/Koenkk/zigbee2mqtt/discussions/19680#discussioncomment-7868445
                                if (key === "current") {
                                    payload.power = 0;
                                }
                                publish(payload);
                            }, time * 1000).unref();
                            globalStore.putValue(msg.endpoint, key, timer);
                            delete result[key];
                        }
                    }
                }
            }

            // Device takes a lot of time to report power 0 in some cases. When the state is OFF we can assume power == 0
            // https://github.com/Koenkk/zigbee2mqtt/discussions/19680#discussioncomment-7868445
            if (meta.state.state === "OFF") {
                result.power = 0;
            }

            return result;
        },
    } satisfies Fz.Converter<"haElectricalMeasurement", undefined, ["attributeReport", "readResponse"]>,
    cover_options: {
        cluster: "closuresWindowCovering",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            const result: KeyValueAny = {};
            if (msg.data.tuyaMovingState !== undefined) {
                const value = msg.data.tuyaMovingState;
                const movingLookup: KeyValueAny = {0: "UP", 1: "STOP", 2: "DOWN"};
                result[utils.postfixWithEndpointName("moving", msg, model, meta)] = movingLookup[value];
            }
            if (msg.data.tuyaCalibration !== undefined) {
                const value = msg.data.tuyaCalibration;
                const calibrationLookup: KeyValueAny = {0: "ON", 1: "OFF"};
                result[utils.postfixWithEndpointName("calibration", msg, model, meta)] = calibrationLookup[value];
            }
            if (msg.data.tuyaMotorReversal !== undefined) {
                const value = msg.data.tuyaMotorReversal;
                const reversalLookup: KeyValueAny = {0: "OFF", 1: "ON"};
                result[utils.postfixWithEndpointName("motor_reversal", msg, model, meta)] = reversalLookup[value];
            }
            if (msg.data.moesCalibrationTime !== undefined) {
                const value = msg.data.moesCalibrationTime / 10.0;
                if (["_TZ3000_cet6ch1r", "_TZ3000_5iixzdo7"].includes(meta.device.manufacturerName)) {
                    const endpoint = msg.endpoint.ID;
                    const calibrationLookup: KeyValueAny = {1: "to_open", 2: "to_close"};
                    result[utils.postfixWithEndpointName(`calibration_time_${calibrationLookup[endpoint]}`, msg, model, meta)] = value;
                } else {
                    result[utils.postfixWithEndpointName("calibration_time", msg, model, meta)] = value;
                }
            }
            return result;
        },
    } satisfies Fz.Converter<"closuresWindowCovering", TuyaClosuresWindowCovering, ["attributeReport", "readResponse"]>,
    cover_options_2: {
        cluster: "closuresWindowCovering",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            const result: KeyValueAny = {};
            if (msg.data.moesCalibrationTime !== undefined) {
                const value = msg.data.moesCalibrationTime / 100;
                result[utils.postfixWithEndpointName("calibration_time", msg, model, meta)] = value;
            }
            if (msg.data.tuyaMotorReversal !== undefined) {
                const value = msg.data.tuyaMotorReversal;
                const reversalLookup: KeyValueAny = {0: "OFF", 1: "ON"};
                result[utils.postfixWithEndpointName("motor_reversal", msg, model, meta)] = reversalLookup[value];
            }
            return result;
        },
    } satisfies Fz.Converter<"closuresWindowCovering", TuyaClosuresWindowCovering, ["attributeReport", "readResponse"]>,
    operation_mode: {
        cluster: "genOnOff",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            if (msg.data.tuyaOperationMode !== undefined) {
                const value = msg.data.tuyaOperationMode;
                const lookup: KeyValueAny = {0: "command", 1: "event"};
                return {operation_mode: lookup[value]};
            }
        },
    } satisfies Fz.Converter<"genOnOff", TuyaGenOnOff, ["attributeReport", "readResponse"]>,
    switch_scene: {
        cluster: "genOnOff",
        type: "commandTuyaAction",
        convert: (model, msg, publish, options, meta) => {
            if (utils.hasAlreadyProcessedMessage(msg, model)) return;
            // Since it is a non standard ZCL command, no default response is send from zigbee-herdsman
            // Send the defaultResponse here, otherwise the second button click delays.
            // https://github.com/Koenkk/zigbee2mqtt/issues/8149
            return {action: "switch_scene", action_scene: msg.data.value};
        },
    } satisfies Fz.Converter<"genOnOff", TuyaGenOnOff, "commandTuyaAction">,
    multi_action: {
        cluster: "genOnOff",
        type: ["commandTuyaAction", "commandTuyaAction2"],
        convert: (model, msg, publish, options, meta) => {
            if (utils.hasAlreadyProcessedMessage(msg, model)) return;

            // biome-ignore lint/suspicious/noImplicitAnyLet: ignored using `--suppress`
            let action;
            if (msg.type === "commandTuyaAction") {
                const lookup: KeyValueAny = {0: "single", 1: "double", 2: "hold"};
                action = lookup[msg.data.value];
            } else if (msg.type === "commandTuyaAction2") {
                const lookup: KeyValueAny = {0: "rotate_right", 1: "rotate_left"};
                action = lookup[msg.data.value];
            }

            return {action};
        },
    } satisfies Fz.Converter<"genOnOff", TuyaGenOnOff, ["commandTuyaAction", "commandTuyaAction2"]>,
    led_controller: {
        cluster: "lightingColorCtrl",
        type: ["attributeReport", "readResponse"],
        options: [exposes.options.color_sync()],
        convert: (model, msg, publish, options, meta) => {
            const result: KeyValueAny = {};

            if (msg.data.colorTemperature !== undefined) {
                const value = Number(msg.data.colorTemperature);
                const color_temp = utils.postfixWithEndpointName("color_temp", msg, model, meta);
                result[color_temp] = value;
            }

            if (msg.data.tuyaBrightness !== undefined) {
                const brightness = utils.postfixWithEndpointName("brightness", msg, model, meta);
                result[brightness] = msg.data.tuyaBrightness;
            }

            if (msg.data.tuyaRgbMode !== undefined) {
                const color_mode = utils.postfixWithEndpointName("color_mode", msg, model, meta);
                if (msg.data.tuyaRgbMode === 1) {
                    result[color_mode] = constants.colorModeLookup[0];
                } else {
                    result[color_mode] = constants.colorModeLookup[2];
                }
            }

            const color = utils.postfixWithEndpointName("color", msg, model, meta);
            result[color] = {};

            if (msg.data.currentHue !== undefined) {
                result[color].hue = utils.mapNumberRange(msg.data.currentHue, 0, 254, 0, 360);
                result[color].h = result[color].hue;
            }

            if (msg.data.currentSaturation !== undefined) {
                result[color].saturation = utils.mapNumberRange(msg.data.currentSaturation, 0, 254, 0, 100);
                result[color].s = result[color].saturation;
            }

            // Use postfixWithEndpointName with an empty value to get just the postfix that
            // can be added to the result keys.
            const epPostfix = utils.postfixWithEndpointName("", msg, model, meta);
            return Object.assign(result, libColor.syncColorState(result, meta.state, msg.endpoint, options, epPostfix));
        },
    } satisfies Fz.Converter<"lightingColorCtrl", TuyaLightingColorCtrl, ["attributeReport", "readResponse"]>,
    relay_din_led_indicator: {
        cluster: "genOnOff",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            const property = 0x8001;

            if (msg.data[property] !== undefined) {
                const dict: KeyValueNumberString = {0: "off", 1: "on_off", 2: "off_on"};
                const value = msg.data[property] as number;

                if (dict[value] !== undefined) {
                    return {[utils.postfixWithEndpointName("indicator_mode", msg, model, meta)]: dict[value]};
                }
            }
        },
    } satisfies Fz.Converter<"genOnOff", undefined, ["attributeReport", "readResponse"]>,
    TS110E: {
        cluster: "genLevelCtrl",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            const result: KeyValue = {};
            if (msg.data["64515"] !== undefined) {
                result.min_brightness = utils.mapNumberRange(msg.data["64515"] as number, 0, 1000, 1, 255);
            }
            if (msg.data["64516"] !== undefined) {
                result.max_brightness = utils.mapNumberRange(msg.data["64516"] as number, 0, 1000, 1, 255);
            }
            if (msg.data["61440"] !== undefined) {
                const propertyName = utils.postfixWithEndpointName("brightness", msg, model, meta);
                result[propertyName] = utils.mapNumberRange(msg.data["61440"] as number, 0, 1000, 0, 255);
            }
            return result;
        },
    } satisfies Fz.Converter<"genLevelCtrl", undefined, ["attributeReport", "readResponse"]>,
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    TS110E_light_type: {
        cluster: "genLevelCtrl",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            const result: KeyValue = {};
            if (msg.data["64514"] !== undefined) {
                const lookup: Record<number, string> = {0: "led", 1: "incandescent", 2: "halogen"};
                result.light_type = lookup[msg.data["64514"] as number];
            }
            return result;
        },
    } satisfies Fz.Converter<"genLevelCtrl", undefined, ["attributeReport", "readResponse"]>,
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    TS110E_switch_type: {
        cluster: "genLevelCtrl",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            const result: KeyValue = {};
            if (msg.data["64514"] !== undefined) {
                const lookup: Record<number, string> = {0: "momentary", 1: "toggle", 2: "state"};
                const propertyName = utils.postfixWithEndpointName("switch_type", msg, model, meta);
                result[propertyName] = lookup[msg.data["64514"] as number];
            }
            return result;
        },
    } satisfies Fz.Converter<"genLevelCtrl", undefined, ["attributeReport", "readResponse"]>,
    ts0216_siren: {
        cluster: "ssIasWd",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            const result: KeyValueAny = {};
            if (msg.data.maxDuration !== undefined) result.duration = msg.data.maxDuration;
            if (msg.data["2"] !== undefined) {
                result.volume = utils.mapNumberRange(msg.data["2"] as number, 100, 10, 0, 100);
            }

            if (["_TYZB01_sbpc1zrb"].includes(meta.device.manufacturerName) && typeof msg.data["2"] === "number") {
                const volData = msg.data["2"];
                result.volume = volData === 0 ? 0 : utils.mapNumberRange(volData, 100, 33, 1, 100);
            }

            if (msg.data["61440"] !== undefined) {
                result.alarm = msg.data["61440"] !== 0;
            }
            return result;
        },
    } satisfies Fz.Converter<"ssIasWd", undefined, ["attributeReport", "readResponse"]>,
    /** Continues tuyaFirmwareId configuration */
    mcu_version: {
        cluster: "manuSpecificTuya",
        type: ["commandMcuVersionResponse"],
        convert: (model, msg, publish, options, meta) => {
            if (msg.device.genBasic.swBuildId && !msg.device.meta.hasCustomFirmwareId) {
                return; // leave default Firmware ID, if it exists
            }

            const z = msg.device.genBasic.appVersion;
            const m = msg.data.version;

            if (!z || !m) {
                return;
            }

            const swBuildId = `Zigbee module: ${decodeTuyaVersion(z)}, MCU module: ${decodeTuyaVersion(m)}`;

            // Some devices send this on every data query; saving rewrites the whole database synchronously,
            // https://github.com/Koenkk/zigbee2mqtt/issues/33609
            if (msg.device.genBasic.swBuildId === swBuildId && msg.device.meta.hasCustomFirmwareId) {
                return;
            }

            msg.device.genBasic.swBuildId = swBuildId;
            msg.device.meta.hasCustomFirmwareId = true;
            msg.device.save();
        },
    } satisfies Fz.Converter<"manuSpecificTuya", undefined, ["commandMcuVersionResponse"]>,
};

export {tuyaFz as fz};

export function getHandlersForDP(
    name: string,
    dp: number,
    type: number,
    converter: Tuya.ValueConverterSingle,
    readOnly?: boolean,
    skip?: (meta: Tz.Meta) => boolean,
    endpoint?: string,
    useGlobalSequence?: boolean,
    // biome-ignore lint/suspicious/noExplicitAny: generic
): [Fz.Converter<"manuSpecificTuya", undefined, any>[], Tz.Converter[]] {
    const keyName = endpoint ? `${name}_${endpoint}` : name;
    const fromZigbee = [
        {
            cluster: "manuSpecificTuya",
            type: ["commandDataResponse", "commandDataReport", "commandActiveStatusReport", "commandActiveStatusReportAlt"],
            convert: (model, msg, publish, options, meta) => {
                const dpValue = msg.data.dpValues.find((d: Tuya.DpValue) => d.dp === dp);
                if (dpValue) {
                    return {[keyName]: converter.from(getDataValue(dpValue))};
                }
            },
        } satisfies Fz.Converter<
            "manuSpecificTuya",
            undefined,
            ["commandDataResponse", "commandDataReport", "commandActiveStatusReport", "commandActiveStatusReportAlt"]
        >,
    ];

    const toZigbee: Tz.Converter[] = readOnly
        ? undefined
        : [
              {
                  key: [name],
                  endpoints: endpoint ? [endpoint] : undefined,
                  convertSet: async (entity, key, value, meta) => {
                      // A set converter is only called once; therefore we need to loop
                      const state: KeyValue = {};
                      if (Array.isArray(meta.mapped)) throw new Error("Not supported for groups");
                      for (const [attr, value] of Object.entries(meta.message)) {
                          const convertedKey: string =
                              meta.mapped.meta?.multiEndpoint && meta.endpoint_name && !attr.startsWith(`${key}_`)
                                  ? `${attr}_${meta.endpoint_name}`
                                  : attr;
                          // logger.debug(`key: ${key}, convertedKey: ${convertedKey}, keyName: ${keyName}`);
                          if (convertedKey !== keyName) continue;
                          if (skip?.(meta)) continue;

                          const convertedValue = await converter.to(value, meta);
                          const sendCommand = utils.getMetaValue(entity, meta.mapped, "tuyaSendCommand", undefined, "dataRequest");
                          const seq = useGlobalSequence ? undefined : 1;
                          // logger.debug(`dp: ${dp}, value: ${value}, convertedValue: ${convertedValue}`);

                          if (convertedValue === undefined) {
                              // conversion done inside converter, ignore.
                          } else if (type === dataTypes.bool) {
                              await sendDataPointBool(entity, dp, convertedValue as boolean, sendCommand, seq);
                          } else if (type === dataTypes.number) {
                              await sendDataPointValue(entity, dp, convertedValue as number, sendCommand, seq);
                          } else if (type === dataTypes.string) {
                              await sendDataPointStringBuffer(entity, dp, convertedValue as string, sendCommand, seq);
                          } else if (type === dataTypes.raw) {
                              await sendDataPointRaw(entity, dp, Buffer.from(convertedValue as number[]), sendCommand, seq);
                          } else if (type === dataTypes.enum) {
                              await sendDataPointEnum(entity, dp, convertedValue as number, sendCommand, seq);
                          } else if (type === dataTypes.bitmap) {
                              await sendDataPointBitmap(entity, dp, convertedValue as number, sendCommand, seq);
                          } else {
                              throw new Error(`Don't know how to send type '${typeof convertedValue}'`);
                          }

                          state[key] = value;
                      }
                      return {state};
                  },
              },
          ];

    return [fromZigbee, toZigbee];
}

export interface TuyaDPEnumLookupArgs {
    name: string;
    dp: number;
    type?: number;
    lookup?: KeyValue;
    description?: string;
    readOnly?: boolean;
    endpoint?: string;
    skip?: (meta: Tz.Meta) => boolean;
    expose?: Expose;
}
export interface TuyaDPBinaryArgs {
    name: string;
    dp: number;
    type: number;
    valueOn: [string | boolean, unknown];
    valueOff: [string | boolean, unknown];
    description?: string;
    readOnly?: boolean;
    endpoint?: string;
    skip?: (meta: Tz.Meta) => boolean;
    expose?: Expose;
}

export interface TuyaDPNumericArgs {
    name: string;
    dp: number;
    type: number;
    description?: string;
    readOnly?: boolean;
    endpoint?: string;
    unit?: string;
    skip?: (meta: Tz.Meta) => boolean;
    valueMin?: number;
    valueMax?: number;
    valueStep?: number;
    scale?: number | [number, number, number, number];
    expose?: exposes.Numeric;
}

export interface TuyaDPLightArgs {
    state: {dp: number; type: number; valueOn: [string | boolean, unknown]; valueOff: [string | boolean, unknown]; skip?: (meta: Tz.Meta) => boolean};
    brightness: {dp: number; type: number; scale?: number | [number, number, number, number]};
    max?: {dp: number; type: number; scale?: number | [number, number, number, number]};
    min?: {dp: number; type: number; scale?: number | [number, number, number, number]};
    colorTemp?: {dp: number; type: number; range: Range; scale?: number | [number, number, number, number]};
    // color?: {dp: number, type: number, scale?: number | [number, number, number, number]},
    endpoint?: string;
}
/**
 * - Decodes "Zigbee module version" from `appVersion`
 * - Also requests "MCU module version" on TS0601 models
 * - Populates Firmware ID with the results (if the device does not provide `swBuildId`)
 */
const tuyaFirmwareId = async (device: Zh.Device) => {
    if (device.genBasic.swBuildId && !device.meta.hasCustomFirmwareId) {
        return; // leave default Firmware ID, if it exists
    }

    if (device.modelID === "TS0601") {
        await device.endpoints[0].command("manuSpecificTuya", "mcuVersionRequest", {seq: 0x0002});
        return; // wait for response, continue in tuyaFz.mcu_version
    }

    const z = device.genBasic.appVersion;
    if (!z) {
        return;
    }

    device.genBasic.swBuildId = decodeTuyaVersion(z);
    device.save();
    device.meta.hasCustomFirmwareId = true;
};

const tuyaModernExtend = {
    electricityMeasurementPoll(
        args: {
            electricalMeasurement?: false | ((device: Zh.Device) => boolean);
            metering?: true | ((device: Zh.Device) => boolean);
            optionDescription?: string;
        } = {},
    ): ModernExtend {
        const {electricalMeasurement = true, metering = false, optionDescription = undefined} = args;

        let option = exposes.options.measurement_poll_interval();
        if (optionDescription !== undefined) {
            option = option.withDescription(optionDescription);
        }

        return modernExtend.poll({
            key: "measurement",
            option,
            defaultIntervalSeconds: 60,
            poll: async (device) => {
                const endpoint = device.getEndpoint(1);
                if (typeof electricalMeasurement === "boolean" ? electricalMeasurement : electricalMeasurement(device)) {
                    await endpoint.read("haElectricalMeasurement", ["rmsVoltage", "rmsCurrent", "activePower"]);
                }
                if (typeof metering === "boolean" ? metering : metering(device)) {
                    await endpoint.read("seMetering", ["currentSummDelivered"]);
                }
            },
        });
    },
    dpTHZBSettings(): ModernExtend {
        // DP 119 holds all auto settings in one 13-byte hex string. Each property is exposed on its own so
        // it can be set individually (e.g. from Home Assistant); every write merges with the last known state.
        const dp = 0x77;
        const keys = [
            "auto_mode",
            "temperature_threshold_high",
            "temperature_threshold_high_action",
            "temperature_threshold_low",
            "temperature_threshold_low_action",
        ] as const;
        type Key = (typeof keys)[number];
        type Settings = {
            [K in Key]: K extends "auto_mode" ? boolean : K extends "temperature_threshold_high" | "temperature_threshold_low" ? number : string;
        };
        const toComposite = (s: Settings) => ({
            enabled: s.auto_mode,
            temp_greater_value: s.temperature_threshold_high,
            temp_greater_then: s.temperature_threshold_high_action,
            temp_lower_value: s.temperature_threshold_low,
            temp_lower_then: s.temperature_threshold_low_action,
        });
        const fromComposite = (c: KeyValueAny): Partial<Settings> => {
            const s: Partial<Settings> = {};
            if (c == null || typeof c !== "object") return s;
            if (c.enabled !== undefined) s.auto_mode = c.enabled;
            if (c.temp_greater_value !== undefined) s.temperature_threshold_high = c.temp_greater_value;
            if (c.temp_greater_then !== undefined) s.temperature_threshold_high_action = c.temp_greater_then;
            if (c.temp_lower_value !== undefined) s.temperature_threshold_low = c.temp_lower_value;
            if (c.temp_lower_then !== undefined) s.temperature_threshold_low_action = c.temp_lower_then;
            return s;
        };
        const threshold = (name: string, description: string) =>
            e.numeric(name, ea.STATE_SET).withValueMin(-20).withValueMax(80).withValueStep(0.1).withUnit("°C").withDescription(description);

        const exposes = [
            e
                .binary("auto_mode", ea.STATE_SET, true, false)
                .withDescription("Let the device switch the relay based on the temperature thresholds. Only applied while manual_mode is OFF."),
            threshold("temperature_threshold_high", "Upper temperature threshold"),
            e.enum("temperature_threshold_high_action", ea.STATE_SET, ["ON", "OFF"]).withDescription("Relay action above the upper threshold"),
            threshold("temperature_threshold_low", "Lower temperature threshold"),
            e.enum("temperature_threshold_low_action", ea.STATE_SET, ["ON", "OFF"]).withDescription("Relay action below the lower threshold"),
            e
                .composite("auto_settings", "auto_settings", ea.STATE_SET)
                .withDescription("All auto settings at once (same data as the individual properties).")
                .withFeature(e.binary("enabled", ea.STATE_SET, true, false).withDescription("Enable auto settings"))
                .withFeature(e.enum("temp_greater_then", ea.STATE_SET, ["ON", "OFF"]).withDescription("Greater action"))
                .withFeature(threshold("temp_greater_value", "Temperature greater than value"))
                .withFeature(e.enum("temp_lower_then", ea.STATE_SET, ["ON", "OFF"]).withDescription("Lower action"))
                .withFeature(threshold("temp_lower_value", "Temperature lower than value")),
        ];

        const fromZigbee = [
            {
                cluster: "manuSpecificTuya",
                type: ["commandDataResponse", "commandDataReport", "commandActiveStatusReport", "commandActiveStatusReportAlt"],
                convert: (model, msg, publish, options, meta) => {
                    const dpValue = msg.data.dpValues.find((d: Tuya.DpValue) => d.dp === dp);
                    if (!dpValue) return;
                    const buffer = Buffer.from(getDataValue(dpValue) as string, "hex");
                    if (buffer.length < 13) return;
                    const s: Settings = {
                        auto_mode: buffer.readUint16LE(0) === 0x80,
                        temperature_threshold_high: buffer.readInt32LE(2) / 10,
                        temperature_threshold_high_action: buffer.readUint8(6) ? "ON" : "OFF",
                        temperature_threshold_low: buffer.readInt32LE(8) / 10,
                        temperature_threshold_low_action: buffer.readUint8(12) ? "ON" : "OFF",
                    };
                    return {...s, auto_settings: toComposite(s)};
                },
            } satisfies Fz.Converter<
                "manuSpecificTuya",
                undefined,
                ["commandDataResponse", "commandDataReport", "commandActiveStatusReport", "commandActiveStatusReportAlt"]
            >,
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: ["auto_settings", ...keys],
                convertSet: async (entity, key, value, meta) => {
                    // Last known state < values in this message.
                    const merged: KeyValueAny = fromComposite(meta.state.auto_settings);
                    for (const k of keys) if (meta.state[k] != null) merged[k] = meta.state[k];
                    Object.assign(merged, fromComposite(meta.message.auto_settings));
                    for (const k of keys) if (meta.message[k] !== undefined) merged[k] = meta.message[k];

                    // All settings are written at once, so an unknown one would overwrite the value stored in the device.
                    // The device does not answer a dataQuery, so the current values cannot be requested.
                    const unknown = keys.filter((k) => merged[k] == null);
                    if (unknown.length) {
                        throw new Error(`Current value of ${unknown.join(", ")} is unknown, set all auto settings at once first.`);
                    }
                    const s = merged as Settings;

                    const buffer = Buffer.alloc(13);
                    buffer.writeUint16LE(s.auto_mode ? 0x80 : 0x00, 0);
                    buffer.writeInt32LE(Math.round(s.temperature_threshold_high * 10), 2);
                    buffer.writeUInt8(s.temperature_threshold_high_action === "ON" ? 1 : 0, 6);
                    buffer.writeUInt8(1, 7);
                    buffer.writeInt32LE(Math.round(s.temperature_threshold_low * 10), 8);
                    buffer.writeUInt8(s.temperature_threshold_low_action === "ON" ? 1 : 0, 12);
                    const sendCommand = utils.getMetaValue(entity, meta.mapped, "tuyaSendCommand", undefined, "dataRequest");
                    await sendDataPointStringBuffer(entity, dp, buffer.toString("hex"), sendCommand, 1);
                    return {state: {...s, auto_settings: toComposite(s)}};
                },
            },
        ];

        return {exposes, fromZigbee, toZigbee, isModernExtend: true};
    },
    tuyaBase(
        args: {
            dp?: true;
            queryOnDeviceAnnounce?: true | ((device: Zh.Device) => boolean);
            queryOnConfigure?: true;
            bindBasicOnConfigure?: true;
            queryIntervalSeconds?: number;
            forceTimeUpdates?: true;
            timeStart?: "2000" | "1970";
        } = {},
    ): ModernExtend {
        const {
            dp = false,
            queryOnDeviceAnnounce = false,
            queryOnConfigure = false,
            bindBasicOnConfigure = false,
            queryIntervalSeconds = 0,
            // Allow force updating for device with a very bad clock
            // Every hour when a message is received the time will be updated.
            forceTimeUpdates = false,
            timeStart = "off",
        } = args;

        const fzConverter: Fz.Converter<
            "manuSpecificTuya",
            undefined,
            [
                "commandMcuSyncTime",
                "commandMcuGatewayConnectionStatus",
                "commandDataResponse",
                "commandDataReport",
                "commandDataReportAlt",
                "commandActiveStatusReport",
                "commandActiveStatusReportAlt",
            ]
        > = {
            type: [
                "commandMcuSyncTime",
                "commandMcuGatewayConnectionStatus",
                "commandDataResponse",
                "commandDataReport",
                "commandDataReportAlt",
                "commandActiveStatusReport",
                "commandActiveStatusReportAlt",
            ],
            cluster: "manuSpecificTuya",
            convert: (model, msg, publish, options, meta) => {
                let forceTimeUpdate = false;
                if (forceTimeUpdates) {
                    const nextLocalTimeUpdate = globalStore.getValue(msg.device, "nextLocalTimeUpdate");
                    forceTimeUpdate = nextLocalTimeUpdate == null || nextLocalTimeUpdate < Date.now();
                }

                let selectedTimeStart = timeStart;

                const timeStartOption = options.time_start as string;
                if (timeStartOption) {
                    if (["1970", "2000", "off"].includes(timeStartOption as string)) {
                        selectedTimeStart = timeStartOption;
                    } else {
                        logger.warning(`Invalid option "${timeStartOption}" for ${meta.device.ieeeAddr}.time_start, using default`, NS);
                    }
                }

                if (selectedTimeStart !== "off" && (msg.type === "commandMcuSyncTime" || forceTimeUpdate)) {
                    globalStore.putValue(msg.device, "nextLocalTimeUpdate", Date.now() + 3600 * 1000);
                    const offset = selectedTimeStart === "2000" ? constants.OneJanuary2000 : 0;
                    const utcTime = Math.round((Date.now() - offset) / 1000);
                    const localTime = utcTime - new Date().getTimezoneOffset() * 60;
                    const payload = {
                        payloadSize: 8,
                        payload: [...convertDecimalValueTo4ByteHexArray(utcTime), ...convertDecimalValueTo4ByteHexArray(localTime)],
                    };
                    msg.endpoint
                        .command("manuSpecificTuya", "mcuSyncTime", payload, {})
                        .catch((error) => logger.error(`Failed to sync time with '${msg.device.ieeeAddr}' (${error})`, NS));
                } else if (msg.type === "commandMcuGatewayConnectionStatus") {
                    // "payloadSize" is actually the request's sequence number, the response has to echo it,
                    // otherwise the device keeps repeating the request.
                    const seq = (msg.data as {payloadSize: number}).payloadSize;
                    // Requests are often received multiple times, only respond once.
                    const last = globalStore.getValue(msg.device, "lastGatewayConnectionStatus");
                    if (last !== undefined && last.seq === seq && Date.now() - last.time < 5000) return;
                    globalStore.putValue(msg.device, "lastGatewayConnectionStatus", {seq, time: Date.now()});
                    // "payload" can have the following values:
                    // 0x00: The gateway is not connected to the internet.
                    // 0x01: The gateway is connected to the internet.
                    // 0x02: The request timed out after three seconds.
                    msg.endpoint
                        .command(
                            "manuSpecificTuya",
                            "mcuGatewayConnectionStatus",
                            {payloadSize: seq, payload: 1},
                            {disableResponse: true, disableDefaultResponse: true},
                        )
                        .catch((error) => logger.error(`Failed respond to gateway connection status '${msg.device.ieeeAddr}' (${error})`, NS));
                }
            },
        };

        const result: ModernExtend = {
            configure: [configureMagicPacket],
            isModernExtend: true,
            fromZigbee: [fzConverter, tuyaFz.mcu_version],
            toZigbee: [],
            options: [tuyaOptions.timeStart(timeStart)],
            onEvent: [],
        };

        if (queryOnConfigure) {
            result.configure.push(configureQuery);
        }

        result.configure.push(tuyaFirmwareId);

        if (bindBasicOnConfigure) {
            result.configure.push(configureBindBasic);
        }

        if (queryOnDeviceAnnounce) {
            result.onEvent.push((event) => {
                // Some devices require a dataQuery on deviceAnnounce, otherwise they don't report any data
                if (event.type === "deviceAnnounce") {
                    const shouldQuery =
                        typeof queryOnDeviceAnnounce === "function" ? queryOnDeviceAnnounce(event.data.device) : queryOnDeviceAnnounce;
                    if (shouldQuery) {
                        event.data.device.endpoints[0]
                            .command("manuSpecificTuya", "dataQuery", {})
                            .catch((error) => logger.error(`Failed to query '${event.data.device.ieeeAddr}' on device announce (${error})`, NS));
                    }
                }
            });
        }

        const tuyaGenBasic = tuyaClusters.addTuyaGenBasicCluster();
        const tuyaGenGroups = tuyaClusters.addTuyaGenGroupsCluster();
        const tuyaGenOnOff = tuyaClusters.addTuyaGenOnOffCluster();
        const tuyaGenLevelCtrl = tuyaClusters.addTuyaGenLevelCtrlCluster();
        const customCluster2 = tuyaClusters.addManuSpecificTuya2Cluster();
        const customCluster3 = tuyaClusters.addManuSpecificTuya3Cluster();
        result.onEvent = [
            ...(tuyaGenBasic.onEvent ?? []),
            ...(tuyaGenGroups.onEvent ?? []),
            ...(tuyaGenOnOff.onEvent ?? []),
            ...(tuyaGenLevelCtrl.onEvent ?? []),
            ...(customCluster2.onEvent ?? []),
            ...(customCluster3.onEvent ?? []),
            ...(result.onEvent ?? []),
        ];
        result.configure = [
            ...(tuyaGenBasic.configure ?? []),
            ...(tuyaGenGroups.configure ?? []),
            ...(tuyaGenOnOff.configure ?? []),
            ...(tuyaGenLevelCtrl.configure ?? []),
            ...(customCluster2.configure ?? []),
            ...(customCluster3.configure ?? []),
            ...(result.configure ?? []),
        ];

        if (args.queryIntervalSeconds !== undefined) {
            const queryPoll = modernExtend.poll({
                key: "data_query",
                optionKey: "data_query_interval",
                defaultIntervalSeconds: queryIntervalSeconds,
                option: dp ? tuyaOptions.dataQueryInterval(queryIntervalSeconds) : undefined,
                poll: async (device) => await device.endpoints[0].command("manuSpecificTuya", "dataQuery", {}),
            });
            result.options.push(...queryPoll.options);
            result.onEvent.push(...queryPoll.onEvent);
        }

        if (dp) {
            result.fromZigbee.push(tuyaFz.datapoints);
            result.toZigbee.push(tuyaTz.datapoints);
        }

        return result;
    },
    dpEnumLookup(args: Partial<TuyaDPEnumLookupArgs>): ModernExtend {
        const {name, dp, type, lookup, description, readOnly, endpoint, expose, skip} = args;
        let exp: Expose;
        if (expose) {
            exp = expose;
        } else {
            exp = new exposes.Enum(name, readOnly ? ea.STATE : ea.STATE_SET, Object.keys(lookup)).withDescription(description);
        }
        if (endpoint) exp = exp.withEndpoint(endpoint);

        const handlers = getHandlersForDP(
            name,
            dp,
            type,
            {
                from: (value: unknown) => utils.getFromLookupByValue(value, lookup),
                to: (value: unknown) => utils.getFromLookup(value, lookup),
            },
            readOnly,
            skip,
            endpoint,
        );

        return {exposes: [exp], fromZigbee: handlers[0], toZigbee: handlers[1], isModernExtend: true};
    },
    dpBinary(args: Partial<TuyaDPBinaryArgs>): ModernExtend {
        const {name, dp, type, valueOn, valueOff, description, readOnly, endpoint, expose, skip} = args;
        let exp: Expose;
        if (expose) {
            exp = expose;
        } else {
            exp = e.binary(name, readOnly ? ea.STATE : ea.STATE_SET, valueOn[0], valueOff[0]).withDescription(description);
        }
        if (endpoint) exp = exp.withEndpoint(endpoint);

        const handlers = getHandlersForDP(
            name,
            dp,
            type,
            {
                from: (value: unknown) => (value === valueOn[1] ? valueOn[0] : valueOff[0]),
                to: (value: unknown) => (value === valueOn[0] ? valueOn[1] : valueOff[1]),
            },
            readOnly,
            skip,
            endpoint,
        );

        return {exposes: [exp], fromZigbee: handlers[0], toZigbee: handlers[1], isModernExtend: true};
    },
    dpNumeric(args: Partial<TuyaDPNumericArgs>): ModernExtend {
        const {name, dp, type, description, readOnly, endpoint, unit, valueMax, valueMin, valueStep, scale, expose, skip} = args;
        let exp: exposes.Numeric;
        if (expose) {
            exp = expose;
        } else {
            exp = e.numeric(name, readOnly ? ea.STATE : ea.STATE_SET).withDescription(description);
        }
        if (endpoint) exp = exp.withEndpoint(endpoint);
        if (unit) exp = exp.withUnit(unit);
        if (valueMin !== undefined) exp = exp.withValueMin(valueMin);
        if (valueMax !== undefined) exp = exp.withValueMax(valueMax);
        if (valueStep !== undefined) exp = exp.withValueStep(valueStep);

        // biome-ignore lint/suspicious/noImplicitAnyLet: ignored using `--suppress`
        let converter;
        if (scale === undefined) {
            converter = valueConverterBasic.raw();
        } else {
            if (Array.isArray(scale)) {
                converter = valueConverterBasic.scale(scale[0], scale[1], scale[2], scale[3]);
            } else {
                converter = valueConverterBasic.divideBy(scale);
            }
        }

        const handlers = getHandlersForDP(name, dp, type, converter, readOnly, skip, endpoint);

        return {exposes: [exp], fromZigbee: handlers[0], toZigbee: handlers[1], isModernExtend: true};
    },
    dpLight(args: TuyaDPLightArgs): ModernExtend {
        const {state, brightness, min, max, colorTemp, endpoint} = args;
        let exp = e.light_brightness().setAccess("state", ea.STATE_SET).setAccess("brightness", ea.STATE_SET);
        // biome-ignore lint/suspicious/noExplicitAny: too messy...
        let fromZigbee: Fz.Converter<any>[] = [];
        let toZigbee: Tz.Converter[] = [];
        let ext: ModernExtend;
        if (min) {
            exp = exp.withMinBrightness().setAccess("min_brightness", ea.STATE_SET);
        }
        if (max) {
            exp = exp.withMaxBrightness().setAccess("max_brightness", ea.STATE_SET);
        }
        if (colorTemp) {
            exp = exp.withColorTemp(colorTemp.range).setAccess("color_temp", ea.STATE_SET);
        }
        // if (color) {
        //     exp = exp.withColor(['hs']).setAccess('color_hs', ea.STATE_SET);
        // }
        if (endpoint) exp = exp.withEndpoint(endpoint);
        ext = tuyaModernExtend.dpBinary({
            name: "state",
            dp: state.dp,
            type: state.type,
            valueOn: state.valueOn,
            valueOff: state.valueOff,
            skip: state.skip,
            endpoint: endpoint,
        });
        fromZigbee = [...fromZigbee, ...ext.fromZigbee];
        toZigbee = [...toZigbee, ...ext.toZigbee];
        ext = tuyaModernExtend.dpNumeric({name: "brightness", dp: brightness.dp, type: brightness.type, scale: brightness.scale, endpoint: endpoint});
        fromZigbee = [...fromZigbee, ...ext.fromZigbee];
        toZigbee = [...toZigbee, ...ext.toZigbee];
        if (min) {
            ext = tuyaModernExtend.dpNumeric({name: "min_brightness", dp: min.dp, type: min.type, scale: min.scale, endpoint: endpoint});
            fromZigbee = [...fromZigbee, ...ext.fromZigbee];
            toZigbee = [...toZigbee, ...ext.toZigbee];
        }
        if (max) {
            ext = tuyaModernExtend.dpNumeric({name: "max_brightness", dp: max.dp, type: max.type, scale: max.scale, endpoint: endpoint});
            fromZigbee = [...fromZigbee, ...ext.fromZigbee];
            toZigbee = [...toZigbee, ...ext.toZigbee];
        }
        if (colorTemp) {
            ext = tuyaModernExtend.dpNumeric({
                name: "color_temp",
                dp: colorTemp.dp,
                type: colorTemp.type,
                scale: colorTemp.scale,
                endpoint: endpoint,
            });
            fromZigbee = [...fromZigbee, ...ext.fromZigbee];
            toZigbee = [...toZigbee, ...ext.toZigbee];
        }
        // if (color) {
        //     const handlers = getHandlersForDP('color', color.dp, color.type,
        //         valueConverterBasic.color1000(), undefined, undefined, endpoint);

        //     fromZigbee = [...fromZigbee, ...handlers[0]];
        //     toZigbee = [...toZigbee, ...handlers[1]];
        // }

        // combine extends for one expose
        return {exposes: [exp], fromZigbee, toZigbee, isModernExtend: true};
    },
    dpTemperature(args?: Partial<TuyaDPNumericArgs>): ModernExtend {
        return tuyaModernExtend.dpNumeric({name: "temperature", type: dataTypes.number, readOnly: true, scale: 10, expose: e.temperature(), ...args});
    },
    dpHumidity(args?: Partial<TuyaDPNumericArgs>): ModernExtend {
        return tuyaModernExtend.dpNumeric({name: "humidity", type: dataTypes.number, readOnly: true, expose: e.humidity(), ...args});
    },
    dpBattery(args?: Partial<TuyaDPNumericArgs>): ModernExtend {
        return tuyaModernExtend.dpNumeric({name: "battery", type: dataTypes.number, readOnly: true, expose: e.battery(), ...args});
    },
    dpBatteryState(args?: Partial<TuyaDPEnumLookupArgs>): ModernExtend {
        return tuyaModernExtend.dpEnumLookup({
            name: "battery_state",
            type: dataTypes.number,
            lookup: {low: 0, medium: 1, high: 2},
            readOnly: true,
            expose: tuyaExposes.batteryState(),
            ...args,
        });
    },
    dpTemperatureUnit(args?: Partial<TuyaDPEnumLookupArgs>): ModernExtend {
        return tuyaModernExtend.dpEnumLookup({
            name: "temperature_unit",
            type: dataTypes.enum,
            lookup: {celsius: 0, fahrenheit: 1},
            readOnly: true,
            expose: tuyaExposes.temperatureUnit(),
            ...args,
        });
    },
    dpContact(args?: Partial<TuyaDPBinaryArgs>, invert?: boolean): ModernExtend {
        return tuyaModernExtend.dpBinary({
            name: "contact",
            type: dataTypes.bool,
            valueOn: invert ? [true, true] : [true, false],
            valueOff: invert ? [false, false] : [false, true],
            readOnly: true,
            expose: e.contact(),
            ...args,
        });
    },
    dpAction(args?: Partial<TuyaDPEnumLookupArgs>): ModernExtend {
        const {lookup} = args;
        return tuyaModernExtend.dpEnumLookup({
            name: "action",
            type: dataTypes.number,
            readOnly: true,
            expose: e.action(Object.keys(lookup)),
            ...args,
        });
    },
    dpIlluminance(args?: Partial<TuyaDPNumericArgs>): ModernExtend {
        return tuyaModernExtend.dpNumeric({name: "illuminance", type: dataTypes.number, readOnly: true, expose: e.illuminance(), ...args});
    },
    dpGas(args?: Partial<TuyaDPBinaryArgs>, invert?: boolean): ModernExtend {
        return tuyaModernExtend.dpBinary({
            name: "gas",
            type: dataTypes.enum,
            valueOn: invert ? [true, 1] : [true, 0],
            valueOff: invert ? [false, 0] : [false, 1],
            readOnly: true,
            expose: e.gas(),
            ...args,
        });
    },
    dpOnOff(args?: Partial<TuyaDPBinaryArgs>): ModernExtend {
        const {readOnly} = args;
        return tuyaModernExtend.dpBinary({
            name: "state",
            type: dataTypes.bool,
            valueOn: ["ON", true],
            valueOff: ["OFF", false],
            expose: e.switch().setAccess("state", readOnly ? ea.STATE : ea.STATE_SET),
            ...args,
        });
    },
    dpPowerOnBehavior(args?: Partial<TuyaDPEnumLookupArgs>): ModernExtend {
        const {readOnly} = args;
        let {lookup} = args;
        lookup = lookup || {off: 0, on: 1, previous: 2};
        return tuyaModernExtend.dpEnumLookup({
            name: "power_on_behavior",
            lookup: lookup,
            type: dataTypes.enum,
            expose: e.power_on_behavior(Object.keys(lookup)).withAccess(readOnly ? ea.STATE : ea.STATE_SET),
            ...args,
        });
    },
    tuyaLight(
        args?: modernExtend.LightArgs & {
            minBrightness?: "none" | "attribute" | "command";
            switchType?: boolean;
            doNotDisturb?: boolean;
            colorPowerOnBehavior?: boolean;
        },
    ): ModernExtend {
        args = {minBrightness: "none", powerOnBehavior: false, switchType: false, doNotDisturb: true, colorPowerOnBehavior: !!args?.color, ...args};
        if (args.colorTemp) {
            args.colorTemp = {startup: false, ...args.colorTemp};
        }
        if (args.color) {
            args.color = {applyRedFix: true, enhancedHue: false, ...(utils.isBoolean(args.color) ? {} : args.color)};
        }

        const result = modernExtend.light({...args, powerOnBehavior: false});

        result.fromZigbee.push(tuyaFz.brightness);

        if (args.doNotDisturb) {
            result.toZigbee.push(tuyaTz.do_not_disturb);
            result.exposes.push(tuyaExposes.doNotDisturb());
        }

        if (args.powerOnBehavior) {
            result.fromZigbee.push(tuyaFz.power_on_behavior_2);
            result.toZigbee.push(tuyaTz.power_on_behavior_2);
            if (args.endpointNames) {
                result.exposes.push(...args.endpointNames.map((ee) => e.power_on_behavior().withEndpoint(ee)));
            } else {
                result.exposes.push(e.power_on_behavior());
            }
        }

        if (args.switchType) {
            result.fromZigbee.push(tuyaFz.switch_type);
            result.toZigbee.push(tuyaTz.switch_type);
            result.exposes.push(tuyaExposes.switchType());
        }

        if (args.minBrightness === "attribute") {
            result.fromZigbee.push(tuyaFz.min_brightness_attribute);
            result.toZigbee.push(tuyaTz.min_brightness_attribute);
            result.exposes = result.exposes.map((e) => (typeof e !== "function" && utils.isLightExpose(e) ? e.withMinBrightness() : e));
        } else if (args.minBrightness === "command") {
            result.toZigbee.push(tuyaTz.min_brightness_command);
            result.exposes = result.exposes.map((e) =>
                typeof e !== "function" && utils.isLightExpose(e) ? e.withMinBrightness().setAccess("min_brightness", ea.STATE_SET) : e,
            );
        }

        if (args.colorPowerOnBehavior) {
            result.toZigbee.push(tuyaTz.color_power_on_behavior);
            result.exposes.push(tuyaExposes.colorPowerOnBehavior());
        }

        const tuyaLightingColorCtrl = tuyaClusters.addTuyaLightingColorCtrlCluster();
        result.onEvent = [...(tuyaLightingColorCtrl.onEvent ?? []), ...(result.onEvent ?? [])];
        result.configure = [...(tuyaLightingColorCtrl.configure ?? []), ...(result.configure ?? [])];

        const customCluster3 = tuyaClusters.addManuSpecificTuya3Cluster();
        result.onEvent = [...(customCluster3.onEvent ?? []), ...(result.onEvent ?? [])];
        result.configure = [...(customCluster3.configure ?? []), ...(result.configure ?? [])];

        result.configure.push(configureSetPowerSourceWhenUnknown("Mains (single phase)"));

        return result;
    },
    /** Inching for devices whose firmware replaces every channel's settings in a single write. */
    tuyaInchingSwitchFullTable(quantity: number): ModernExtend {
        const expose = tuyaExposes
            .inchingSwitch(quantity)
            .withDescription(
                "Automatically turn off after each turn on. Supply all channels on the first write. " +
                    "Later partial updates preserve the last sent settings of the other channels.",
            );
        return {
            exposes: [expose],
            fromZigbee: [tuyaFz.inchingSwitch],
            toZigbee: [
                {
                    ...tuyaTz.inchingSwitch,
                    convertSet: async (entity, key, value, meta) => {
                        utils.assertEndpoint(entity);
                        utils.assertObject<KeyValue>(value, key);
                        const update = {...value};
                        const {device} = meta;
                        const previous: Promise<unknown> = globalStore.getValue(device, "inchingSwitchQueue", Promise.resolve());
                        const write = async () => {
                            const remembered: KeyValue = globalStore.getValue(device, "inchingSwitchState", meta.state.inching_control_set);
                            const merged = {...remembered, ...update};
                            const table: KeyValue = {};
                            for (let i = 1; i <= quantity; i++) {
                                const controlKey = `inching_control_${i}`;
                                const timeKey = `inching_time_${i}`;
                                const mode = merged[controlKey];
                                const duration = merged[timeKey];
                                if (mode === undefined || duration === undefined) {
                                    throw new Error(`Missing inching settings for endpoint ${i}; provide all channels on the first write`);
                                }
                                utils.validateValue(mode, ["ENABLE", "DISABLE"]);
                                if (typeof duration !== "number" || !Number.isInteger(duration) || duration < 1 || duration > 65535) {
                                    throw new Error(`${timeKey} must be an integer between 1 and 65535 seconds`);
                                }
                                table[controlKey] = mode;
                                table[timeKey] = duration;
                            }
                            const unknown = Object.keys(update).find((property) => !Object.hasOwn(table, property));
                            if (unknown) throw new Error(`Unknown inching property: ${unknown}`);
                            const result = await tuyaTz.inchingSwitch.convertSet(entity, key, table, meta);
                            globalStore.putValue(device, "inchingSwitchState", table);
                            return result;
                        };
                        const current = previous.then(write, write);
                        globalStore.putValue(device, "inchingSwitchQueue", current);
                        return await current;
                    },
                },
            ],
            isModernExtend: true,
        };
    },
    /**
     * Adds effects (Tuya scenes, lightingColorCtrl command 0xF1) played by the light itself to a light extend:
     * `effect` (replacing the identify effects) and `scene_data` for custom scenes.
     * `lightConverter` replaces the color converters of the light, e.g. for lights that need their own one.
     */
    tuyaLightEffects: (light: ModernExtend, args: {effects: Record<string, TuyaLightSceneUnit[]>; lightConverter?: Tz.Converter}): ModernExtend => {
        const {effects, lightConverter} = args;
        const lightToZigbee = (light.toZigbee ?? []).filter((c) => !c.key.includes("effect"));
        const findConverter = (key: string) => (lightConverter?.key.includes(key) ? lightConverter : lightToZigbee.find((c) => c.key.includes(key)));
        const setMode = async (entity: Zh.Endpoint | Zh.Group, mode: TuyaLightMode) => {
            await entity.command<"lightingColorCtrl", "tuyaRgbMode", TuyaLightingColorCtrl>("lightingColorCtrl", "tuyaRgbMode", {enable: mode});
        };
        const playScene = async (entity: Zh.Endpoint | Zh.Group, scene: TuyaLightScene) => {
            await entity.command<"lightingColorCtrl", "tuyaSceneData", TuyaLightingColorCtrl>("lightingColorCtrl", "tuyaSceneData", {
                data: lightScene.encode(scene),
            });
            await setMode(entity, TuyaLightMode.Scene);
        };
        const leaveScene = async (entity: Zh.Endpoint | Zh.Group, color: boolean, state: KeyValue) => {
            await setMode(entity, color ? TuyaLightMode.Color : TuyaLightMode.White);
            // Some lights (e.g. Skydance WZS5) keep playing the scene after a bare mode switch, a ZCL color command makes them leave it
            const options = {optionsMask: 0, optionsOverride: 0, transtime: 0};
            if (color) {
                const {hue = 0, saturation = 100} = (state.color ?? {}) as KeyValue;
                await entity.command("lightingColorCtrl", "moveToHueAndSaturation", {
                    hue: Math.round(((hue as number) * 254) / 360),
                    saturation: Math.round((saturation as number) * 2.54),
                    ...options,
                });
            } else {
                await entity.command("lightingColorCtrl", "moveToColorTemp", {colortemp: (state.color_temp as number) ?? 300, ...options});
            }
        };
        const isColorKey = (key: string) => key === "color" || key.startsWith("color_temp");

        const lightConverterWithScenes: Tz.Converter = {
            key: [...new Set([...(lightConverter?.key ?? []), "color", "color_temp", "color_temp_percent"])],
            options: lightConverter?.options,
            convertSet: async (entity, key, value, meta) => {
                const converter = findConverter(key);
                if (!converter?.convertSet) return;
                const leave = isColorKey(key) && meta.state.effect !== undefined && meta.state.effect !== "stop";
                if (leave) await leaveScene(entity, key === "color", meta.state);
                const result = (await converter.convertSet(entity, key, value, meta)) || {};
                return isColorKey(key) ? {...result, state: {...result.state, effect: "stop"}} : result;
            },
            convertGet: async (entity, key, meta) => {
                await findConverter(key)?.convertGet?.(entity, key, meta);
            },
        };
        const effect: Tz.Converter = {
            key: ["effect"],
            convertSet: async (entity, key, value, meta) => {
                if (value === "stop") {
                    const color = meta.state.color_mode === "hs" || meta.state.color_mode === "xy";
                    await leaveScene(entity, color, meta.state);
                    const restore: KeyValue = {};
                    for (const k of [color ? "color" : "color_temp", "brightness"]) {
                        if (meta.state[k] !== undefined) restore[k] = meta.state[k];
                    }
                    const used = new Set<Tz.Converter>();
                    for (const k of Object.keys(restore)) {
                        const converter = findConverter(k);
                        if (!converter?.convertSet || used.has(converter)) continue;
                        used.add(converter);
                        const message = Object.fromEntries(Object.entries(restore).filter(([r]) => converter.key.includes(r)));
                        await converter.convertSet(entity, k, restore[k], {
                            ...meta,
                            message: {...message, transition: 0},
                            state: {...meta.state, effect: value},
                        });
                    }
                    return {state: {effect: value}};
                }
                utils.assertString(value, key);
                const units = utils.getFromLookup(value, effects);
                const scene = {id: Object.keys(effects).indexOf(value), units};
                await playScene(entity, scene);
                return {state: {effect: value, scene_data: lightScene.toCloudHex(scene), state: "ON"}};
            },
        };
        const sceneData: Tz.Converter = {
            key: ["scene_data"],
            convertSet: async (entity, key, value, meta) => {
                utils.assertString(value, key);
                const scene = lightScene.fromCloudHex(value);
                if (scene.units.every((unit) => unit.mode === TuyaLightSceneMode.Static)) {
                    throw new Error("Static scenes are not supported, use jump (01) or gradient (02) units");
                }
                await playScene(entity, scene);
                return {state: {effect: "custom", scene_data: lightScene.toCloudHex(scene), state: "ON"}};
            },
        };

        return {
            ...light,
            toZigbee: [lightConverterWithScenes, effect, sceneData, ...lightToZigbee],
            exposes: [
                ...(light.exposes ?? []).filter((expose) => typeof expose === "function" || expose.name !== "effect"),
                e.enum("effect", ea.STATE_SET, [...Object.keys(effects), "stop"]).withDescription("Effect played by the light, 'stop' ends it"),
                e
                    .text("scene_data", ea.STATE_SET)
                    .withDescription(
                        "Custom effect in Tuya cloud scene format (hex): 1 byte id, then per unit (max 8) speed (0-100), duration (0-100), " +
                            "mode (01 jump, 02 gradient), H (0-360), S, V, brightness and color temperature (0-1000), each 2 bytes",
                    ),
            ],
        };
    },
    tuyaOnOff: (
        args: {
            endpoints?: string[];
            powerOutageMemory?: boolean | ((manufacturerName: string) => boolean);
            powerOnBehavior2?: boolean | ((manufacturerName: string) => boolean);
            powerOnBehavior3?: boolean;
            powerOnBehavior?: boolean | ((manufacturerName: string) => boolean);
            switchType?: boolean | ((manufacturerName: string) => boolean);
            switchTypeCurtain?: boolean;
            switchTypeButton?: boolean | ((manufacturerName: string) => boolean);
            backlightModeLowMediumHigh?: boolean;
            indicatorMode?: boolean | ((manufacturerName: string) => boolean);
            indicatorModeNoneRelayPos?: boolean;
            backlightModeOffNormalInverted?: boolean;
            backlightModeOffOn?: boolean | ((manufacturerName: string) => boolean);
            electricalMeasurements?: boolean;
            // biome-ignore lint/suspicious/noExplicitAny: generic
            electricalMeasurementsFzConverter?: Fz.Converter<"haElectricalMeasurement", undefined, any>;
            childLock?: boolean | ((manufacturerName: string) => boolean);
            switchMode?: boolean;
            onOffCountdown?: boolean | ((manufacturerName: string) => boolean);
            inchingSwitch?: boolean | ((manufacturerName: string, modelID?: string) => boolean);
        } = {},
    ): ModernExtend => {
        const {
            onOffCountdown = false,
            indicatorMode = false,
            powerOutageMemory = false,
            childLock = false,
            inchingSwitch = false,
            backlightModeOffOn = false,
            powerOnBehavior2 = false,
            powerOnBehavior3 = false,
            powerOnBehavior = true,
            switchType = false,
            switchTypeButton = false,
        } = args;
        const exposes: (Expose | DefinitionExposesFunction)[] = args.endpoints
            ? args.endpoints.map((ee) => e.switch().withEndpoint(ee))
            : [e.switch()];
        // biome-ignore lint/suspicious/noExplicitAny: generic
        const fromZigbee: Fz.Converter<any, any, any>[] = [fz.on_off];
        const toZigbee: Tz.Converter[] = [];
        if (onOffCountdown) {
            fromZigbee.push(tuyaFz.on_off_countdown);
            // Some devices (e.g. Lidl HG06620) report offWaitTime for ON+countdown instead of onTime
            fromZigbee.push({
                cluster: "genOnOff",
                type: ["attributeReport", "readResponse"] as const,
                convert: (model, msg, publish, options, meta) => {
                    if (msg.data.offWaitTime !== undefined) {
                        const payload: KeyValue = {};
                        const property = utils.postfixWithEndpointName("countdown", msg, model, meta);
                        payload[property] = msg.data.offWaitTime;
                        return payload;
                    }
                },
            });
            toZigbee.push(tuyaTz.on_off_countdown);
            if (typeof onOffCountdown === "function") {
                exposes.push((d) => (onOffCountdown(d.manufacturerName) ? [tuyaExposes.countdown()] : []));
            } else if (args.endpoints) {
                exposes.push(...args.endpoints.map((ee) => tuyaExposes.countdown().withAccess(ea.ALL).withEndpoint(ee)));
            } else {
                exposes.push(tuyaExposes.countdown().withAccess(ea.ALL));
            }
        } else {
            toZigbee.push(tz.on_off);
        }
        if (powerOutageMemory || powerOnBehavior2) {
            // `powerOutageMemory` and `powerOnBehavior2` can both be set, as complementary per-manufacturer
            // predicates, when one definition covers devices that use either mechanism. The manufacturer is
            // only known once the exposes are resolved, so both converter sets are registered here and the
            // lazy exposes decide which key is reachable for a given device. Selecting a branch on the
            // option itself would always pick the first, since a predicate is truthy regardless of outcome.
            if (powerOnBehavior2) {
                // Registered before `power_on_behavior_1` below: both handle the `power_on_behavior` key
                // and the first match wins, so this must take precedence for the devices that expose it.
                fromZigbee.push(tuyaFz.power_on_behavior_2);
                if (typeof powerOnBehavior === "function") {
                    // A `powerOnBehavior` predicate selects the manufacturers that use the global genOnOff attribute
                    // instead. As the first matching converter wins, one converter dispatches per manufacturer.
                    fromZigbee.push(tuyaFz.power_on_behavior_1_global);
                    const pick = (meta: Tz.Meta) =>
                        powerOnBehavior(meta.device?.manufacturerName) ? tuyaTz.power_on_behavior_1 : tuyaTz.power_on_behavior_2;
                    toZigbee.push({
                        key: ["power_on_behavior"],
                        convertSet: (entity, key, value, meta) => pick(meta).convertSet(entity, key, value, meta),
                        convertGet: (entity, key, meta) => pick(meta).convertGet(entity, key, meta),
                    });
                    exposes.push((d) => (powerOnBehavior(d.manufacturerName) ? [e.power_on_behavior()] : []));
                } else {
                    toZigbee.push(tuyaTz.power_on_behavior_2);
                }
                const expose = args.endpoints ? args.endpoints.map((ee) => e.power_on_behavior().withEndpoint(ee)) : [e.power_on_behavior()];
                if (typeof powerOnBehavior2 === "function") {
                    exposes.push((d) => (powerOnBehavior2(d.manufacturerName) ? expose : []));
                } else {
                    exposes.push(...expose);
                }
            }
            if (powerOutageMemory) {
                // Legacy, powerOnBehavior is preferred
                fromZigbee.push(tuyaFz.power_outage_memory);
                toZigbee.push(tuyaTz.power_on_behavior_1);
                if (typeof powerOutageMemory === "function") {
                    exposes.push((d) => (powerOutageMemory(d.manufacturerName) ? [tuyaExposes.powerOutageMemory()] : []));
                } else {
                    exposes.push(tuyaExposes.powerOutageMemory());
                }
            }
        } else if (powerOnBehavior3) {
            const endpointList = args.endpoints || [];
            if (endpointList.length > 0) {
                for (const endpoint of endpointList) {
                    const result = modernExtend.enumLookup({
                        name: "power_on_behavior",
                        lookup: {off: 0, on: 1, previous: 2},
                        cluster: "manuSpecificTuya",
                        attribute: {ID: 0x4002, type: 0x30},
                        description: "Controls the behavior when the device is powered on after power loss",
                        entityCategory: "config",
                        endpointName: endpoint,
                    });
                    fromZigbee.push(...result.fromZigbee);
                    toZigbee.push(...result.toZigbee);
                    exposes.push(...result.exposes);
                }
            } else {
                const result = modernExtend.enumLookup({
                    name: "power_on_behavior",
                    lookup: {off: 0, on: 1, previous: 2},
                    cluster: "manuSpecificTuya",
                    attribute: {ID: 0x4002, type: 0x30},
                    description: "Controls the behavior when the device is powered on after power loss",
                    entityCategory: "config",
                });
                fromZigbee.push(...result.fromZigbee);
                toZigbee.push(...result.toZigbee);
                exposes.push(...result.exposes);
            }
        } else if (powerOnBehavior) {
            fromZigbee.push(tuyaFz.power_on_behavior_1);
            toZigbee.push(tuyaTz.power_on_behavior_1);
            exposes.push(e.power_on_behavior());
        }

        if (switchType) {
            fromZigbee.push(tuyaFz.switch_type);
            toZigbee.push(tuyaTz.switch_type);
            if (typeof switchType === "function") {
                exposes.push((d) => (switchType(d.manufacturerName) ? [tuyaExposes.switchType()] : []));
            } else {
                exposes.push(tuyaExposes.switchType());
            }
        }
        if (args.switchTypeCurtain) {
            fromZigbee.push(tuyaFz.switch_type_curtain);
            toZigbee.push(tuyaTz.switch_type_curtain);
            exposes.push(tuyaExposes.switchTypeCurtain());
        }
        if (switchTypeButton) {
            fromZigbee.push(tuyaFz.switch_type_button);
            toZigbee.push(tuyaTz.switch_type_button);
            if (typeof switchTypeButton === "function") {
                exposes.push((d) => (switchTypeButton(d.manufacturerName) ? [tuyaExposes.switchTypeButton()] : []));
            } else {
                exposes.push(tuyaExposes.switchTypeButton());
            }
        }
        if (backlightModeOffOn) {
            fromZigbee.push(tuyaFz.backlight_mode_off_on);
            toZigbee.push(tuyaTz.backlight_indicator_mode_2);
            if (typeof backlightModeOffOn === "function") {
                exposes.push((d) => (backlightModeOffOn(d.manufacturerName) ? [tuyaExposes.backlightModeOffOn()] : []));
            } else {
                exposes.push(tuyaExposes.backlightModeOffOn());
            }
        }
        if (args.backlightModeLowMediumHigh) {
            fromZigbee.push(tuyaFz.backlight_mode_low_medium_high);
            exposes.push(tuyaExposes.backlightModeLowMediumHigh());
            toZigbee.push(tuyaTz.backlight_indicator_mode_1);
        }
        if (args.backlightModeOffNormalInverted) {
            fromZigbee.push(tuyaFz.backlight_mode_off_normal_inverted);
            exposes.push(tuyaExposes.backlightModeOffNormalInverted());
            toZigbee.push(tuyaTz.backlight_indicator_mode_1);
        }
        if (indicatorMode) {
            fromZigbee.push(tuyaFz.indicator_mode);
            toZigbee.push(tuyaTz.backlight_indicator_mode_1);
            if (typeof indicatorMode === "function") {
                exposes.push((d) => (indicatorMode(d.manufacturerName) ? [tuyaExposes.indicatorMode()] : []));
            } else {
                exposes.push(tuyaExposes.indicatorMode());
            }
        }
        if (args.indicatorModeNoneRelayPos) {
            fromZigbee.push(tuyaFz.indicator_mode_none_relay_pos);
            exposes.push(tuyaExposes.indicatorModeNoneRelayPos());
            toZigbee.push(tuyaTz.backlight_indicator_mode_none_relay_pos);
        }
        if (args.electricalMeasurements) {
            fromZigbee.push(args.electricalMeasurementsFzConverter || fz.electrical_measurement, fz.metering);
            exposes.push(e.power(), e.current(), e.voltage(), e.energy());
        }
        if (childLock) {
            fromZigbee.push(tuyaFz.child_lock);
            toZigbee.push(tuyaTz.child_lock);
            if (typeof childLock === "function") {
                exposes.push((d) => (childLock(d.manufacturerName) ? [e.child_lock()] : []));
            } else {
                exposes.push(e.child_lock());
            }
        }

        if (args.switchMode) {
            if (args.endpoints) {
                args.endpoints.forEach((ep) => {
                    const epExtend = tuyaModernExtend.tuyaSwitchMode({
                        description: `Switch mode ${ep}`,
                        endpointName: ep,
                    });
                    fromZigbee.push(...epExtend.fromZigbee);
                    toZigbee.push(...epExtend.toZigbee);
                    exposes.push(...epExtend.exposes);
                });
            } else {
                const extend = tuyaModernExtend.tuyaSwitchMode({description: "Switch mode"});
                fromZigbee.push(...extend.fromZigbee);
                toZigbee.push(...extend.toZigbee);
                exposes.push(...extend.exposes);
            }
        }

        if (inchingSwitch) {
            const quantity = args.endpoints?.length ?? 1;
            fromZigbee.push(tuyaFz.inchingSwitch);
            toZigbee.push(tuyaTz.inchingSwitch);
            if (typeof inchingSwitch === "function") {
                exposes.push((d) =>
                    inchingSwitch(d.manufacturerName, utils.isDummyDevice(d) ? undefined : d.modelID) ? [tuyaExposes.inchingSwitch(quantity)] : [],
                );
            } else {
                exposes.push(tuyaExposes.inchingSwitch(quantity));
            }
        }

        const configure = [configureSetPowerSourceWhenUnknown("Mains (single phase)")];

        return {exposes, fromZigbee, toZigbee, isModernExtend: true, configure};
    },
    dpBacklightMode(args?: Partial<TuyaDPEnumLookupArgs>): ModernExtend {
        const {readOnly} = args;
        let {lookup} = args;
        lookup = lookup || {off: 0, normal: 1, inverted: 2};
        return tuyaModernExtend.dpEnumLookup({
            name: "backlight_mode",
            lookup: lookup,
            type: dataTypes.enum,
            expose: tuyaExposes.backlightModeOffNormalInverted().withAccess(readOnly ? ea.STATE : ea.STATE_SET),
            ...args,
        });
    },
    combineActions(actions: ModernExtend[]): ModernExtend {
        let newValues: (string | number)[] = [];
        // biome-ignore lint/suspicious/noExplicitAny: too messy
        let newFromZigbee: Fz.Converter<any>[] = [];
        let description: string;
        // collect action values and handlers
        for (const actionME of actions) {
            const {exposes, fromZigbee} = actionME;
            newValues = newValues.concat((exposes[0] as exposes.Enum).values);
            description = (exposes[0] as exposes.Enum).description;
            newFromZigbee = newFromZigbee.concat(fromZigbee);
        }

        // create single enum-expose
        const exp = new exposes.Enum("action", ea.STATE, newValues).withDescription(description);

        return {exposes: [exp], fromZigbee: newFromZigbee, isModernExtend: true};
    },
    tuyaCoverSwitchType: (args?: Partial<modernExtend.EnumLookupArgs<"closuresWindowCovering">>) =>
        modernExtend.enumLookup<"closuresWindowCovering", TuyaClosuresWindowCovering>({
            name: "switch_type",
            lookup: {momentary: 0, toggle: 1},
            cluster: "closuresWindowCovering",
            attribute: "tuyaSwitchType",
            description: "Type of the installed switch",
            entityCategory: "config",
            ...args,
        }),
    tuyaSwitchMode: (args?: Partial<modernExtend.EnumLookupArgs<"manuSpecificTuya3">>) =>
        modernExtend.enumLookup<"manuSpecificTuya3", ManuSpecificTuya3>({
            name: "switch_mode",
            lookup: {switch: 0, scene: 1},
            cluster: "manuSpecificTuya3",
            attribute: "switchMode",
            description: "Work mode for switch",
            entityCategory: "config",
            ...args,
        }),
    tuyaLedIndicator(): ModernExtend {
        const fromZigbee = [tuyaFz.backlight_mode_off_normal_inverted];
        const exp = tuyaExposes.backlightModeOffNormalInverted();
        const toZigbee = [tuyaTz.backlight_indicator_mode_1];

        return {exposes: [exp], toZigbee, fromZigbee, isModernExtend: true};
    },
    tuyaMagicPacket(): ModernExtend {
        return {configure: [configureMagicPacket], isModernExtend: true};
    },
    tuyaOnOffAction(args?: Partial<modernExtend.ActionEnumLookupArgs<"genOnOff">>): ModernExtend {
        return modernExtend.actionEnumLookup<"genOnOff", TuyaGenOnOff, ["commandTuyaAction"]>({
            actionLookup: {0: "single", 1: "double", 2: "hold"},
            cluster: "genOnOff",
            commands: ["commandTuyaAction"],
            attribute: "value",
        });
    },
    tuyaOnOffActionLegacy(args: {actions: ("single" | "double" | "hold")[]; endpointNames?: string[]}): ModernExtend {
        // For new devices use tuyaOnOffAction instead
        const actions = args.actions.flatMap((a) => (args.endpointNames ? args.endpointNames.map((e) => `${e}_${a}`) : [a]));
        const exposes: Expose[] = [e.action(actions)];
        const fromZigbee = [tuyaFz.on_off_action];
        return {exposes, fromZigbee, isModernExtend: true};
    },
    dpChildLock(args?: Partial<TuyaDPBinaryArgs>): ModernExtend {
        return tuyaModernExtend.dpBinary({
            name: "child_lock",
            type: dataTypes.bool,
            valueOn: ["LOCK", true],
            valueOff: ["UNLOCK", false],
            expose: e.child_lock(),
            ...args,
        });
    },
    tuyaWeatherForecast(
        args: {
            includeCurrentWeather?: boolean;
            numberOfForecastDays?: number;
            correctForNegativeValues?: boolean;
            /** Applied to temperatures before sending, takes precedence over `correctForNegativeValues` */
            temperatureTransform?: (value: number) => number;
            weatherConditionMap?: TuyaWeatherCondition;
            /**
             * Layout of the `tuyaWeatherSync` reply.
             * - `default`: starts with the protocol version and location type (`0x11 0x00`)
             *   and ends with a `0x00`. Works for the M8/M9 Pro panels.
             * - `requestSequence`: starts with the two bytes echoed back from the request
             *   and has no trailing byte. Some firmwares (e.g. `_TZE284_0or4eirj`) accept
             *   the default reply with status `SUCCESS` but keep showing `--°C` and keep
             *   polling every minute until they get this layout.
             */
            replyFormat?: "default" | "requestSequence";
        } = {},
    ): ModernExtend {
        const {
            includeCurrentWeather = true,
            numberOfForecastDays = 3,
            correctForNegativeValues = false,
            temperatureTransform,
            weatherConditionMap = M8ProTuyaWeatherCondition,
            replyFormat = "default",
        } = args;

        const tz_fileds = includeCurrentWeather ? ["temperature_0", "humidity_0", "condition_0"] : [];

        for (let i = 1; i <= numberOfForecastDays; ++i) {
            tz_fileds.push(`temperature_${i}`);
            tz_fileds.push(`humidity_${i}`);
            tz_fileds.push(`condition_${i}`);
        }

        function _vCorr(val: number): number {
            if (temperatureTransform) return temperatureTransform(val);
            if (correctForNegativeValues && val < 1) {
                return val - 1;
            }
            return val;
        }

        function _prepareTuyaWeatherSyncPayload(
            meta: Fz.Meta | Tz.Meta,
            numberOfForecastDays: number,
            includeCurrentWeather: boolean,
            sequencePrefix?: Buffer,
        ): Buffer {
            const useSequence = replyFormat === "requestSequence" && sequencePrefix !== undefined;
            let bOffset = 0;
            // 2 bytes of header, 4 bytes of controls, then for every requested ID one byte
            // for the ID itself plus its values (temperature and humidity are 2 bytes each,
            // the weather condition is 1), and for the default layout a trailing 0x00.
            const valueCount = (includeCurrentWeather ? 1 : 0) + numberOfForecastDays;
            const buffer = Buffer.alloc(2 + 4 + (1 + valueCount * 2) + (1 + valueCount * 2) + (1 + valueCount) + (useSequence ? 0 : 1));

            if (useSequence) {
                sequencePrefix.copy(buffer, bOffset);
                bOffset += 2;
            } else {
                buffer.writeUInt8(0x11, bOffset++);
                buffer.writeUInt8(0, bOffset++);
            }
            buffer.writeUInt8(0x12, bOffset++);
            buffer.writeUInt8(numberOfForecastDays, bOffset++);
            buffer.writeUInt8(0x13, bOffset++);

            const weather_values: Record<TuyaWeatherID, number[]> = {1: [], 2: [], 3: []};

            if (includeCurrentWeather) {
                buffer.writeUInt8(0x1, bOffset++);
                weather_values[TuyaWeatherID.Temperature].push(
                    "temperature_0" in meta.state ? (_vCorr(meta.state["temperature_0"] as number) as number) : 0,
                );
                weather_values[TuyaWeatherID.Humidity].push("humidity_0" in meta.state ? (meta.state["humidity_0"] as number) : 0);
                weather_values[TuyaWeatherID.Condition].push(
                    "condition_0" in meta.state ? weatherConditionMap[meta.state["condition_0"] as keyof typeof weatherConditionMap] : 0,
                );
            } else {
                buffer.writeUInt8(0x0, bOffset++);
            }

            for (let i = 1; i <= numberOfForecastDays; ++i) {
                weather_values[TuyaWeatherID.Temperature].push(
                    `temperature_${i}` in meta.state ? (_vCorr(meta.state[`temperature_${i}`] as number) as number) : 0,
                );
                weather_values[TuyaWeatherID.Humidity].push(`humidity_${i}` in meta.state ? (meta.state[`humidity_${i}`] as number) : 0);
                weather_values[TuyaWeatherID.Condition].push(
                    `condition_${i}` in meta.state ? weatherConditionMap[meta.state[`condition_${i}`] as keyof typeof weatherConditionMap] : 0,
                );
            }

            for (const id of [1, 2, 3]) {
                buffer.writeUInt8(id, bOffset++);
                for (const j of weather_values[id as TuyaWeatherID]) {
                    if (id === TuyaWeatherID.Temperature) {
                        buffer.writeInt16BE(j, bOffset);
                        bOffset += 2;
                    } else if (id === TuyaWeatherID.Humidity) {
                        buffer.writeInt16BE(j, bOffset);
                        bOffset += 2;
                    } else if (id === TuyaWeatherID.Condition) {
                        buffer.writeUInt8(j, bOffset++);
                    }
                }
            }
            if (!useSequence) {
                buffer.writeUInt8(0, bOffset++);
            }
            return buffer;
        }

        const fzConverter: Fz.Converter<"manuSpecificTuya", undefined, ["commandTuyaWeatherRequest"]> = {
            type: ["commandTuyaWeatherRequest"],
            cluster: "manuSpecificTuya",
            convert: (model, msg, publish, options, meta) => {
                if (msg.type === "commandTuyaWeatherRequest") {
                    // Although the parameter is specified as "Data length" in the documentation, some devices
                    // send values in this field that don't correspond to the rest of packet data. Relying on this
                    // field would lead to parsing errors in those cases, thus it's required to search for constant flags.
                    let bOffset = 0;
                    const buffer = msg.data.payload;
                    const _length = buffer.readUInt16LE(bOffset);
                    bOffset += 2;
                    const _version_number = buffer.readUInt8(bOffset++);
                    const _location_type = buffer.readUInt8(bOffset++);
                    const weather_request = [];

                    let nextField = buffer.readUInt8(bOffset++);

                    while (nextField !== 0x12 && nextField !== 0x13) {
                        weather_request.push(nextField);
                        nextField = buffer.readUInt8(bOffset++);
                    }

                    const number_of_forecast_days = nextField === 0x12 ? buffer.readUInt8(bOffset++) : 0;
                    const _current_weather_flag = nextField === 0x12 ? buffer.readUInt8(bOffset++) : 0;
                    const include_current_weather = buffer.readUInt8(bOffset++) !== 0;

                    // Devices using the `requestSequence` layout expect the first two bytes
                    // of their own request back; remember them for unsolicited updates too.
                    let sequencePrefix: Buffer | undefined;
                    if (replyFormat === "requestSequence" && buffer.length >= 4 && buffer[2] === 0x11 && (buffer[3] === 0x00 || buffer[3] === 0x01)) {
                        sequencePrefix = Buffer.from(buffer.subarray(0, 2));
                        globalStore.putValue(msg.device, "weatherSequencePrefix", sequencePrefix);
                    }

                    const pld = _prepareTuyaWeatherSyncPayload(meta, number_of_forecast_days, include_current_weather, sequencePrefix);

                    msg.endpoint
                        .command("manuSpecificTuya", "tuyaWeatherSync", {payload: pld})
                        .catch((error) =>
                            logger.warning(() => `Failed to sync '${msg.device.ieeeAddr}:${msg.endpoint.ID}' on weather request (${error})`, NS),
                        );
                }
            },
        };

        const tzConverter: Tz.Converter = {
            key: tz_fileds,
            convertSet: (entity, key, value, meta) => {
                meta.state[key] = value;

                const sequencePrefix = replyFormat === "requestSequence" ? globalStore.getValue(meta.device, "weatherSequencePrefix") : undefined;
                if (replyFormat === "requestSequence" && sequencePrefix === undefined) {
                    // Nothing to echo back yet: the device polls for the weather on its own,
                    // the new value is picked up with the next request.
                    return {state: {[key]: value}};
                }

                const pld = _prepareTuyaWeatherSyncPayload(meta, numberOfForecastDays, includeCurrentWeather, sequencePrefix);

                entity
                    .command("manuSpecificTuya", "tuyaWeatherSync", {payload: pld})
                    .catch(
                        (error) => () =>
                            logger.warning(`Failed to sync weather for '${utils.isGroup(entity) ? entity.groupID : entity.ID}' (${error})`, NS),
                    );

                return {state: {[key]: value}};
            },
        };

        const result: ModernExtend = {
            configure: [],
            isModernExtend: true,
            fromZigbee: [fzConverter],
            toZigbee: [tzConverter],
        };

        return result;
    },
};

export {tuyaModernExtend as modernExtend};

const tuyaClusters = {
    addTuyaClosuresWindowCoveringCluster: () =>
        modernExtend.deviceAddCustomCluster("closuresWindowCovering", {
            name: "closuresWindowCovering",
            ID: Zcl.Clusters.closuresWindowCovering.ID,
            attributes: {
                tuyaMovingState: {name: "tuyaMovingState", ID: 0xf000, type: Zcl.DataType.ENUM8, write: true, max: 0xff},
                tuyaCalibration: {name: "tuyaCalibration", ID: 0xf001, type: Zcl.DataType.ENUM8, write: true, max: 0xff},
                tuyaMotorReversal: {name: "tuyaMotorReversal", ID: 0xf002, type: Zcl.DataType.ENUM8, write: true, max: 0xff},
                moesCalibrationTime: {name: "moesCalibrationTime", ID: 0xf003, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                tuyaSwitchType: {name: "tuyaSwitchType", ID: 0x8000, type: Zcl.DataType.ENUM8, write: true, max: 0xff},
            },
            commands: {},
            commandsResponse: {},
        }),
    addTuyaGenBasicCluster: () =>
        modernExtend.deviceAddCustomCluster("genBasic", {
            name: "genBasic",
            ID: Zcl.Clusters.genBasic.ID,
            attributes: {},
            commands: {
                tuyaSetup: {name: "tuyaSetup", ID: 0xf0, parameters: []},
            },
            commandsResponse: {},
        }),
    addTuyaGenGroupsCluster: () =>
        modernExtend.deviceAddCustomCluster("genGroups", {
            name: "genGroups",
            ID: Zcl.Clusters.genGroups.ID,
            attributes: {},
            commands: {
                miboxerSetZones: {name: "miboxerSetZones", ID: 0xf0, parameters: [{name: "zones", type: Zcl.BuffaloZclDataType.LIST_MIBOXER_ZONES}]},
            },
            commandsResponse: {},
        }),
    addTuyaGenOnOffCluster: () =>
        modernExtend.deviceAddCustomCluster("genOnOff", {
            name: "genOnOff",
            ID: Zcl.Clusters.genOnOff.ID,
            attributes: {
                tuyaBacklightSwitch: {name: "tuyaBacklightSwitch", ID: 0x5000, type: Zcl.DataType.ENUM8, write: true, max: 0xff},
                tuyaBacklightMode: {name: "tuyaBacklightMode", ID: 0x8001, type: Zcl.DataType.ENUM8, write: true, max: 0xff},
                moesStartUpOnOff: {name: "moesStartUpOnOff", ID: 0x8002, type: Zcl.DataType.ENUM8, write: true, max: 0xff},
                tuyaOperationMode: {name: "tuyaOperationMode", ID: 0x8004, type: Zcl.DataType.ENUM8, write: true, max: 0xff},
            },
            commands: {
                tuyaCountdown: {
                    name: "tuyaCountdown",
                    ID: 0xf0,
                    parameters: [{name: "data", type: Zcl.BuffaloZclDataType.BUFFER}],
                },
                tuyaAction2: {name: "tuyaAction2", ID: 0xfc, parameters: [{name: "value", type: Zcl.DataType.UINT8, max: 0xff}]},
                tuyaAction: {
                    name: "tuyaAction",
                    ID: 0xfd,
                    parameters: [
                        {name: "value", type: Zcl.DataType.UINT8, max: 0xff},
                        {name: "data", type: Zcl.BuffaloZclDataType.BUFFER},
                    ],
                },
            },
            commandsResponse: {},
        }),
    addTuyaGenLevelCtrlCluster: () =>
        modernExtend.deviceAddCustomCluster("genLevelCtrl", {
            name: "genLevelCtrl",
            ID: Zcl.Clusters.genLevelCtrl.ID,
            attributes: {},
            commands: {
                moveToLevelTuya: {
                    name: "moveToLevelTuya",
                    ID: 0xf0,
                    parameters: [
                        {name: "level", type: Zcl.DataType.UINT16, max: 0xffff},
                        {name: "transtime", type: Zcl.DataType.UINT16, max: 0xffff},
                    ],
                },
            },
            commandsResponse: {},
        }),
    addTuyaLightingColorCtrlCluster: () =>
        modernExtend.deviceAddCustomCluster("lightingColorCtrl", {
            name: "lightingColorCtrl",
            ID: Zcl.Clusters.lightingColorCtrl.ID,
            attributes: {
                tuyaRgbMode: {name: "tuyaRgbMode", ID: 0xf000, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                tuyaBrightness: {name: "tuyaBrightness", ID: 0xf001, type: Zcl.DataType.UINT8, write: true, max: 0xff},
            },
            commands: {
                tuyaMoveToHueAndSaturationBrightness: {
                    name: "tuyaMoveToHueAndSaturationBrightness",
                    ID: 0x06,
                    parameters: [
                        {name: "hue", type: Zcl.DataType.UINT8, max: 0xff},
                        {name: "saturation", type: Zcl.DataType.UINT8, max: 0xff},
                        {name: "transtime", type: Zcl.DataType.UINT16, max: 0xffff},
                        {name: "brightness", type: Zcl.DataType.UINT8, max: 0xff},
                    ],
                },
                tuyaSetMinimumBrightness: {
                    name: "tuyaSetMinimumBrightness",
                    ID: 0xe0,
                    parameters: [{name: "minimum", type: Zcl.DataType.UINT16, max: 0xffff}],
                },
                tuyaMoveToHueAndSaturationBrightness2: {
                    name: "tuyaMoveToHueAndSaturationBrightness2",
                    ID: 0xe1,
                    parameters: [
                        {name: "hue", type: Zcl.DataType.UINT16, max: 0xffff},
                        {name: "saturation", type: Zcl.DataType.UINT16, max: 0xffff},
                        {name: "brightness", type: Zcl.DataType.UINT16, max: 0xffff},
                    ],
                },
                tuyaRgbMode: {name: "tuyaRgbMode", ID: 0xf0, parameters: [{name: "enable", type: Zcl.DataType.UINT8, max: 0xff}]},
                tuyaOnStartUp: {
                    name: "tuyaOnStartUp",
                    ID: 0xf9,
                    parameters: [
                        {name: "mode", type: Zcl.DataType.UINT16, max: 0xffff},
                        {name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8},
                    ],
                },
                tuyaDoNotDisturb: {name: "tuyaDoNotDisturb", ID: 0xfa, parameters: [{name: "enable", type: Zcl.DataType.UINT8, max: 0xff}]},
                tuyaSceneData: {name: "tuyaSceneData", ID: 0xf1, parameters: [{name: "data", type: Zcl.BuffaloZclDataType.BUFFER}]},
                tuyaOnOffTransitionTime: {
                    name: "tuyaOnOffTransitionTime",
                    ID: 0xfb,
                    parameters: [
                        {name: "unknown", type: Zcl.DataType.UINT8, max: 0xff},
                        {name: "onTransitionTime", type: Zcl.BuffaloZclDataType.BIG_ENDIAN_UINT24},
                        {name: "offTransitionTime", type: Zcl.BuffaloZclDataType.BIG_ENDIAN_UINT24},
                    ],
                },
            },
            commandsResponse: {},
        }),
    addManuSpecificTuya2Cluster: (): ModernExtend =>
        modernExtend.deviceAddCustomCluster("manuSpecificTuya2", {
            name: "manuSpecificTuya2",
            ID: 0xe002,
            attributes: {
                alarmTemperatureMax: {name: "alarmTemperatureMax", ID: 0xd00a, type: Zcl.DataType.INT16, write: true, min: -32768, max: 32767},
                alarmTemperatureMin: {name: "alarmTemperatureMin", ID: 0xd00b, type: Zcl.DataType.INT16, write: true, min: -32768, max: 32767},
                alarmHumidityMax: {name: "alarmHumidityMax", ID: 0xd00d, type: Zcl.DataType.INT16, write: true, min: -32768, max: 32767},
                alarmHumidityMin: {name: "alarmHumidityMin", ID: 0xd00e, type: Zcl.DataType.INT16, write: true, min: -32768, max: 32767},
                alarmHumidity: {name: "alarmHumidity", ID: 0xd00f, type: Zcl.DataType.ENUM8, write: true, max: 0xff},
                alarmTemperature: {name: "alarmTemperature", ID: 0xd006, type: Zcl.DataType.ENUM8, write: true, max: 0xff},
                unknown: {name: "unknown", ID: 0xd010, type: Zcl.DataType.UINT8, write: true, max: 0xff},
            },
            commands: {},
            commandsResponse: {},
        }),
    addManuSpecificTuya3Cluster: (): ModernExtend =>
        modernExtend.deviceAddCustomCluster("manuSpecificTuya3", {
            name: "manuSpecificTuya3",
            ID: 0xe001,
            attributes: {
                powerOnBehavior: {name: "powerOnBehavior", ID: 0xd010, type: Zcl.DataType.ENUM8, write: true, max: 0xff},
                switchMode: {name: "switchMode", ID: 0xd020, type: Zcl.DataType.ENUM8, write: true, max: 0xff},
                switchType: {name: "switchType", ID: 0xd030, type: Zcl.DataType.ENUM8, write: true, max: 0xff},
            },
            commands: {
                setOptions1: {name: "setOptions1", ID: 0xe5, parameters: [{name: "data", type: Zcl.BuffaloZclDataType.BUFFER}]},
                setOptions2: {name: "setOptions2", ID: 0xe6, parameters: [{name: "data", type: Zcl.BuffaloZclDataType.BUFFER}]},
                setOptions3: {name: "setOptions3", ID: 0xe7, parameters: [{name: "data", type: Zcl.BuffaloZclDataType.BUFFER}]},
            },
            commandsResponse: {},
        }),
    addTuyaCommonPrivateCluster: (): ModernExtend =>
        modernExtend.deviceAddCustomCluster("manuSpecificTuya4", {
            name: "manuSpecificTuya4",
            ID: 0xe000,
            attributes: {
                random_timing: {name: "random_timing", ID: 0xd001, type: Zcl.DataType.CHAR_STR, write: true},
                cycle_timing: {name: "cycle_timing", ID: 0xd002, type: Zcl.DataType.CHAR_STR, write: true},
                inching: {name: "inching", ID: 0xd003, type: Zcl.DataType.CHAR_STR, write: true},
            },
            commands: {
                setRandomTiming: {
                    name: "setRandomTiming",
                    ID: 0xf7,
                    parameters: [{name: "payload", type: Zcl.BuffaloZclDataType.BUFFER}],
                },
                setCycleTiming: {
                    name: "setCycleTiming",
                    ID: 0xf8,
                    parameters: [{name: "payload", type: Zcl.BuffaloZclDataType.BUFFER}],
                },
                setInchingSwitch: {
                    name: "setInchingSwitch",
                    ID: 0xfb,
                    parameters: [{name: "payload", type: Zcl.BuffaloZclDataType.BUFFER}],
                },
            },
            commandsResponse: {},
        }),
};

export {tuyaClusters as clusters};
