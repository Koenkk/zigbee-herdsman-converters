import {getTimeClusterAttributes, Zcl} from "zigbee-herdsman";
import * as fz from "../converters/fromZigbee";
import * as tz from "../converters/toZigbee";
import * as constants from "../lib/constants";
import {modernExtend as ewelinkModernExtend} from "../lib/ewelink";
import * as exposes from "../lib/exposes";
import {logger} from "../lib/logger";
import * as m from "../lib/modernExtend";
import * as reporting from "../lib/reporting";
import {
    deviceLocal2000ToUTCSeconds,
    type FirmwareFeatureGate,
    firmwareSupportFeaturesVersion,
    formatUtcSecondsToIsoWithOffset,
    getRuntimeLocalOffsetSeconds,
    parseIsoWithOffsetToUtcSeconds,
    parseSWVZFRawZclCommand,
    readAttributesInBatches,
    readUInt16LE,
    readUInt32LE,
    shiftUtcSecondsByOffsetMonths,
    signedInt32MilliToValue,
    toBigEndianUInt32,
    toUInt16LEBytes,
    toUInt32LEBytes,
    utcToDeviceLocal2000Seconds,
    withConditionalEnumValues,
    withConditionalExpose,
    YEAR_2000_IN_UTC,
    zclArrayValueToBytes,
} from "../lib/sonoff";
import * as globalStore from "../lib/store";
import * as tuya from "../lib/tuya";
import type {
    Configure,
    DefinitionExposesFunction,
    DefinitionWithExtend,
    DummyDevice,
    Expose,
    Fz,
    KeyValue,
    KeyValueAny,
    ModernExtend,
    OnEvent,
    Publish,
    Tz,
    Zh,
} from "../lib/types";
import * as utils from "../lib/utils";

const {ewelinkAction, ewelinkBattery} = ewelinkModernExtend;

const NS = "zhc:sonoff";
const manufacturerOptions = {
    manufacturerCode: Zcl.ManufacturerCode.SHENZHEN_COOLKIT_TECHNOLOGY_CO_LTD,
    disableDefaultResponse: false,
};
const defaultResponseOptions = {disableDefaultResponse: false};
const disableDefaultResponseOptions = {disableDefaultResponse: true};
const e = exposes.presets;
const ea = exposes.access;

interface SonoffBasicZB1GSP {
    attributes: {
        scenePowerReportValue: number;
        acCurrentMaxOverloadEnable: number;
        acCurrentMaxOverload: number;
        acVoltageMaxOverloadEnable: number;
        acVoltageMaxOverload: number;
        acPowerMaxOverload: number;
        acPowerMaxOverloadEnable: number;
        totalEnergyConsumption: number;
    };
    commands: {
        clearHistory: {deviceType: number; deviceLength: number; eventType: number};
        readRecord: {data: number[]};
        readElectricityRecords: {data: number[]};
    };
    commandResponses: {
        readRecordResp: {data: number[]};
    };
}

interface SonoffSnzb02d {
    attributes: {
        comfortTemperatureMax: number;
        comfortTemperatureMin: number;
        comfortHumidityMin: number;
        comfortHumidityMax: number;
        temperatureUnits: number;
        temperatureCalibration: number;
        humidityCalibration: number;
    };
    commands: never;
    commandResponses: never;
}

interface SonoffSnzb02p {
    attributes: {
        temperatureCalibration: number;
        humidityCalibration: number;
    };
    commands: never;
    commandResponses: never;
}

interface SonoffSnzb02ld {
    attributes: {
        temperatureUnits: number;
        temperatureCalibration: number;
    };
    commands: never;
    commandResponses: never;
}

interface SonoffSnzb02wd {
    attributes: {
        temperatureUnits: number;
        temperatureCalibration: number;
        humidityCalibration: number;
    };
    commands: never;
    commandResponses: never;
}

interface SonoffSnzb02dr2 {
    attributes: {
        comfortTemperatureMax: number;
        comfortTemperatureMin: number;
        comfortHumidityMin: number;
        comfortHumidityMax: number;
        temperatureUnits: number;
        temperatureCalibration: number;
        humidityCalibration: number;
        temperatureSensorSelect: number;
        externalTemperature: number;
        externalHumidity: number;
        remoteSourceItems: number[];
    };
    commands: never;
    commandResponses: never;
}

interface SonoffSnzb02b {
    attributes: {
        temperatureCalibration: number;
        humidityCalibration: number;
    };
    commands: never;
    commandResponses: never;
}
interface SonoffSnzb09p {
    attributes: {
        powerSupplyMode: number;
        alarmSoundEnable: number;
        alarmLightEnable: number;
        alarmSoundType: number;
        alarmVolumeLevel: number;
        alarmDuration: number;
        alarmStatus: number;
        spilt: number;
    };
    commands: {
        alertCommand: {data: Buffer};
    };
    commandResponses: never;
}

interface SonoffSnzb03pr2 {
    attributes: {
        illuminationCompensationOffset: number;
    };
    commands: never;
    commandResponses: never;
}

interface SonoffSnzt03p {
    attributes: {
        illuminationCompensationOffset: number;
    };
    commands: never;
    commandResponses: never;
}

interface SonoffTrvzb {
    attributes: {
        childLock: number;
        tamper: number;
        illumination: number;
        openWindow: number;
        frostProtectionTemperature: number;
        idleSteps: number;
        closingSteps: number;
        valveOpeningLimitVoltage: number;
        valveClosingLimitVoltage: number;
        valveMotorRunningVoltage: number;
        valveOpeningDegree: number;
        valveClosingDegree: number;
        tempAccuracy: number;
        externalTemperatureInput: number;
        temperatureSensorSelect: number;
        temporaryMode: number;
        temporaryModeTime: number;
        temporaryModeTemp: number;
        smartTempControl: number;
        screenDirection: number;
    };
    commands: never;
    commandResponses: never;
}

interface SonoffTrvzbt {
    attributes: {
        childLock: number;
        faultCode: number;
        deviceWorkMode: number;
        openWindow: number;
        frostProtectionTemperature: number;
        idleSteps: number;
        closingSteps: number;
        valveOpeningLimitVoltage: number;
        valveClosingLimitVoltage: number;
        valveMotorRunningVoltage: number;
        valveOpeningDegree: number;
        valveClosingDegree: number;
        externalTemperatureInput: number;
        temperatureSensorSelect: number;
        screenDirection: number;
        temperatureTriggerOfValveOpening: number;
        temperatureControlMode: number;
        temporaryMode: number;
        temporaryModeTime: number;
        temporaryModeTemp: number;
        lowBatteryValveState: number;
        weeklyScheduleActiveNum: number;
        remoteAttributeLinkage: number[];
        hvacMessageNotification: number[];
        heatPercentageHour: number;
        motorTravelCalibration: number;
        motorTravelCalibrationStatus: number;
        screenNightModeEnable: number;
        screenNightModePeriod: SonoffStructValue;
        holidayEnable: number;
        holidaySchedule: SonoffStructValue;
        valveOpeningRatio: number;
        valveDirectControl: number[];
    };
    commands: {
        readTemperatureControlHistory: {data: number[]};
        bluetoothPairing: {data: number[]};
        scheduleGroup: {data: number[]};
    };
    commandResponses: never;
}

interface SonoffSnzb01m {
    attributes: {
        keyActionEvent: number;
    };
    commands: never;
    commandResponses: never;
}

interface SonoffSnzb06p24 {
    attributes: {
        occupancyZoneEnable: number;
        illuminationCompensationOffset: number;
        radarSensitivitySetting: number;
    };
    commands: {
        spatialLearning: {data: number[]};
    };
    commandResponses: never;
}

interface SonoffSnzb02m {
    attributes: {
        hotThreshold: number;
        coldThreshold: number;
        dryThreshold: number;
        dampThreshold: number;
        temperatureCalibration: number;
        humidityCalibration: number;
        pressureCalibration: number;
        temperatureUnit: string;
        pressureUnit: string;
    };
    commands: never;
    commandResponses: never;
}

interface SonoffSnzb02mPressure {
    attributes: {
        pressure: number;
    };
    commands: never;
    commandResponses: never;
}
// **************************** SWV-ZN/ZF related ↓ ****************************
interface SonoffSwvzn {
    attributes: {
        childLock: number;
        realTimeIrrigationDuration: number;
        realTimeIrrigationVolume: number;
        valveAbnormalState: number;
        rainDelayEndDatetime: number;
        hourIrrigationVolume: number;
        hourIrrigationDuration: number;
        manualDefaultSettings: number[];
        seasonalWateringAdjustment: number[];
        irrigationScheduleStatus: number[];
        valveAlarmSettings: number[];
        unitOfWaterFlow: number;
    };
    commands: {
        readRecord: {data: number[]};
        irrigationPlanSettings?: {data: number[]};
        irrigationPlanRemove?: {data: number[]};
        rainDelay?: {data: number[]};
    };
    commandResponses: {
        irrigationPlanReport?: {data: number[]};
        irrigationPlanRemovedReport?: {data: number[]};
    };
}

type SWVZNEWaterFlowUnit = "liter" | "us_gallon" | "imperial_gallon";

// Legacy 0x501D/0x501F/cmd 0x06/0x09 amount unit mapping: 0 = US gallon, 1 = liter
const SWVZNELegacyIrrigationAmountUnitByCode: Record<number, SWVZNEWaterFlowUnit> = {
    0: "us_gallon",
    1: "liter",
};
const SWVZNELegacyIrrigationAmountUnitCodeByName: Record<Exclude<SWVZNEWaterFlowUnit, "imperial_gallon">, number> = {
    us_gallon: 0,
    liter: 1,
};
// Unified 0x5021 UnitOfWaterFlow mapping: 0 = liter, 1 = US gallon, 2 = imperial gallon
const SWVZNEUnifiedWaterFlowUnitByCode: Record<number, SWVZNEWaterFlowUnit> = {
    0: "liter",
    1: "us_gallon",
    2: "imperial_gallon",
};
const SWVZNEUnifiedWaterFlowUnitCodeByName: Record<SWVZNEWaterFlowUnit, number> = {
    liter: 0,
    us_gallon: 1,
    imperial_gallon: 2,
};
// Unified amount unit mapping used by 0x501D/0x501F/cmd 0x06/0x09: 0 = US gallon, 1 = liter, 2 = imperial gallon
const SWVZNEUnifiedIrrigationAmountUnitByCode: Record<number, SWVZNEWaterFlowUnit> = {
    0: "us_gallon",
    1: "liter",
    2: "imperial_gallon",
};
const SWVZNEUnifiedIrrigationAmountUnitCodeByName: Record<SWVZNEWaterFlowUnit, number> = {
    us_gallon: 0,
    liter: 1,
    imperial_gallon: 2,
};
const SWVZNELitersPerWaterFlowUnit: Record<SWVZNEWaterFlowUnit, number> = {
    liter: 1,
    us_gallon: 3.785411784,
    imperial_gallon: 4.54609,
};

const SWVZNENormalizeWaterFlowUnit = (value: unknown): SWVZNEWaterFlowUnit | undefined => {
    if (value === "gallon" || value === "US gallon" || value === "us_gallon") return "us_gallon";
    if (value === "liter" || value === "imperial_gallon") return value;
    return undefined;
};

const SWVZNEIrrigationAmountUnitFromDeviceCode = (code: number, device?: Zh.Device): SWVZNEWaterFlowUnit | undefined => {
    if (featureGates.swvzne_supports_unified_imperial_gallon(device)) {
        return SWVZNEUnifiedIrrigationAmountUnitByCode[code];
    }
    return SWVZNELegacyIrrigationAmountUnitByCode[code];
};

const SWVZNEIrrigationAmountUnitToDeviceCode = (unit: unknown, device?: Zh.Device): number | undefined => {
    const normalizedUnit = SWVZNENormalizeWaterFlowUnit(unit);
    if (!normalizedUnit) return undefined;
    if (featureGates.swvzne_supports_unified_imperial_gallon(device)) return SWVZNEUnifiedIrrigationAmountUnitCodeByName[normalizedUnit];
    if (normalizedUnit === "imperial_gallon") return undefined;
    return SWVZNELegacyIrrigationAmountUnitCodeByName[normalizedUnit];
};

interface SonoffSnzb02ul {
    attributes: {
        comfortTemperatureMax: number;
        comfortTemperatureMin: number;
        temperatureUnits: number;
        comfortHumidityMin: number;
        comfortHumidityMax: number;
        temperatureCalibration: number;
        humidityCalibration: number;
        longitude: number;
        latitude: number;
    };
    commands: {
        getCurrentWeatherInfo: {data: number[]};
    };
    commandResponses: {
        getCurrentWeatherInfoReply: {data: number[]};
    };
}

interface SonoffSsZ2n {
    attributes: {
        temperatureUnits: number;
        temperatureCalibration: number;
        humidityCalibration: number;
        measureInterval: number;
        comfortTemperatureMax: number;
        comfortTemperatureMin: number;
        comfortHumidityMin: number;
        comfortHumidityMax: number;
        frostProtectionTemperature: number;
        temperatureThresholdEnable: number;
        humidityThresholdEnable: number;
        frostThresholdEnable: number;
        temperatureMaxInHour: number;
        temperatureMinInHour: number;
        temperatureAverInHour: number;
        humidityMaxInHour: number;
        humidityMinInHour: number;
        humidityAverInHour: number;
    };
    commands: {
        refreshMeasurements: Record<never, never>;
    };
    commandResponses: never;
}

type SonoffStructElement = {elmType: number; elmVal: unknown};
type SonoffStructValue = SonoffStructElement[];

interface SonoffTpWgzba {
    attributes: {
        childLock: number;
        btPairingBroadcastReq: number;
        openWindow: number;
        frostProtectionTemperature: number;
        temporaryMode: number;
        temporaryModeTime: number;
        temporaryModeTemp: number;
        weeklyScheduleActiveNum: number;
        hvacMessageNotification: number[];
        temperatureControlThreshold: SonoffStructValue;
        radarSensitivityLevel: number;
        radarDoNotDisturbEnable: number;
        radarDoNotDisturbPeriod: SonoffStructValue;
        defaultDisplayPage: number;
        screenWorkingBrightness: number;
        screenStandbyBrightness: number;
        screenNightStandbyBrightness: number;
        screenNightModeEnable: number;
        screenNightModePeriod: SonoffStructValue;
        relayOutputType: number;
        remoteAttributeLinkage: number[];
        currentNtcTemperature: number;
        overheatProtectionTemperature: number;
        overheatProtectionEnable: number;
        radarEnable: number;
        antiStuckEnable: number;
        antiStuckSchedule: SonoffStructValue;
        holidayEnable: number;
        holidaySchedule: SonoffStructValue;
    };
    commands: {
        setTemporaryMode: {data: number[]};
        readTemperatureControlHistory: {data: number[]};
        scheduleGroup: {data: number[]};
    };
    commandResponses: never;
}

// SWV-ZN/ZF history response type
type SonoffSwvHistoryRecord = {
    channel?: string;
    duration: number | null;
    volume?: number | null;
    start: string | Date;
    end: string | Date;
};
// SWV-ZN/ZF history request cache
const swvzfReqCache: Record<
    string,
    Record<
        number,
        {
            startDevice: number;
            endDevice: number;
            startUTC: number;
            endUTC: number;
            offsetSeconds: number;
            updatedAt: number;
        }
    >
> = {};
// SWV-ZN/ZF 30-day history multi-package merge
const swvzfRespCache: Record<
    string,
    {
        packets: Record<number, SonoffSwvHistoryRecord[]>;
        updatedAt: number;
    }
> = {};
// SWV-ZN/ZF multi-package merge cache expiration time
const swvzfCacheExpireTime = 5 * 1000; // 5s

// Build a fromZigbee converter for attributes reported as big-endian 32-bit integers.
const bigEndianNumericFzConvert = (name: string, attributeKey: string): Fz.Converter<string>["convert"] => {
    return (model, msg, publish, options, meta) => {
        if (!(attributeKey in msg.data)) {
            return;
        }

        const rawValue = (msg.data as unknown as KeyValue)[attributeKey];
        utils.assertNumber(rawValue);
        return {
            [name]: toBigEndianUInt32(rawValue),
        };
    };
};

// The device reports delayedPowerOnTime 0 when the delay is disabled but rejects writing 0, so publish null instead of an out-of-range value.
const delayedPowerOnTimeFzConvert = (
    endpointNames?: string[],
): Fz.Converter<"customClusterEwelink", SonoffEwelink, ["attributeReport", "readResponse"]>["convert"] => {
    return function delayedPowerOnTimeFzConvert(model, msg, publish, options, meta) {
        const rawValue = msg.data.delayedPowerOnTime;
        if (rawValue === undefined) return;
        let property = "delayed_power_on_time";
        if (endpointNames) {
            const endpointName = utils.getEndpointName(msg, model, meta);
            if (!endpointNames.includes(endpointName)) return;
            property = `${property}_${endpointName}`;
        }
        // scale: 2, the attribute is reported in half seconds
        return {[property]: rawValue === 0 ? null : rawValue / 2};
    };
};

// Endpoint-specific composite exposes keep child feature property names unchanged; only the outer object property gets the endpoint suffix.
const exposeCompositeEndpoints = <T extends Expose>(expose: T, endpointNames?: string[]): T[] => {
    if (!endpointNames) return [expose];

    return endpointNames.map((endpointName) => {
        const endpointExpose = expose.clone() as T;
        endpointExpose.endpoint = endpointName;
        if (endpointExpose.property) {
            endpointExpose.property = `${endpointExpose.property}_${endpointName}`;
        }
        return endpointExpose;
    });
};
// **************************** SWV-ZN/ZF related ↑ ****************************

const sonoffTrvzbtScheduleDays = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;
type SonoffTrvzbtScheduleDayName = (typeof sonoffTrvzbtScheduleDays)[number];
type SonoffTrvzbtScheduleTransition = {transitionTime: number; heatSetpoint: number};
const sonoffTrvzbtTargetTemperatureRange = {min: 5, max: 30, step: 0.5};
const sonoffTrvzbtScheduleGroupLookup = {"1": 0, "2": 1, "3": 2} as const;
type SonoffTrvzbtSchedulePublicGroup = keyof typeof sonoffTrvzbtScheduleGroupLookup;
const sonoffTrvzbtScheduleGroupInternalRange = {min: 0, max: 2};
const sonoffTrvzbtFrostProtectionTemperatureRange = {min: 5, max: 15, step: 0.5};
const sonoffTrvzbtLocalTemperatureCalibrationRange = {min: -10, max: 10, step: 0.2};
const sonoffTrvzbtRemoteSetpointTemperatureRange = {min: 5, max: 30, step: 0.5};
const sonoffTrvzbtRemoteSetpointTemperatureScale = 100;
type SonoffTemporaryMode = "disabled" | "timer" | "boost";
const sonoffTemporaryModeValues: SonoffTemporaryMode[] = ["disabled", "timer", "boost"];
type SonoffTemporaryModeState = {mode: SonoffTemporaryMode; duration: number; targetTemperature: number};
const sonoffTemporaryModeDefaults: SonoffTemporaryModeState = {mode: "disabled", duration: 5, targetTemperature: 30};
const sonoffTrvzbtTemporaryModeLookup = {disabled: 0xff, timer: 1, boost: 0};

const sonoffTrvzbtTemporaryModeTemperatureScale = 100;
const sonoffTrvzbtFaultCodeLookup = {
    0: "temperature_sensor_issue_detected",
    1: "valve_adjustment_issue_detected",
    2: "battery_too_low_please_replace_the_batteries",
    3: "battery_too_low_for_firmware_upgrade",
    4: "battery_status_abnormal",
    5: "external_temperature_sensor_connection_issue",
} as const;
const sonoffTrvzbtKnownFaultCodeMask = Object.keys(sonoffTrvzbtFaultCodeLookup).reduce((mask, bit) => mask | (1 << Number(bit)), 0);
const sonoffTrvzbtTemperatureControlHistoryValueOffset = 9;
const sonoffTrvzbtTemperatureControlHistoryCacheTimeoutMs = 30 * 1000;
const sonoffTpWgzbaScheduleGroupLookup = {"1": 0, "2": 1, "3": 2} as const;
const sonoffTpWgzbaScheduleGroupInternalRange = {min: 0, max: 2};
const sonoffTpWgzbaTargetTemperatureRange = {min: 5, max: 30, step: 0.5};
const sonoffTpWgzbaFrostProtectionTemperatureRange = {min: 5, max: 15, step: 0.5};
const sonoffTpWgzbaLocalTemperatureCalibrationRange = {min: -10, max: 10, step: 0.2};
const sonoffTpWgzbaTemperatureScale = 100;
const sonoffTpWgzbaRelayOutputLookup = {normally_open_no: 0, normally_closed_nc: 1} as const;
const sonoffTpWgzbaBrightnessRange = {min: 0, max: 8, step: 1};
const sonoffTpWgzbaHysteresisLowRange = {min: -2.6, max: -0.2, step: 0.2};
const sonoffTpWgzbaHysteresisHighRange = {min: 0, max: 2.6, step: 0.2};
const sonoffTpWgzbaHysteresisLowDefault = -2;
const sonoffTpWgzbaHysteresisHighDefault = 2;
const sonoffTpWgzbaExternalTemperatureInputRange = {min: 0.0, max: 99.9, step: 0.1, precision: 1};
const sonoffTemperatureSensorSelectLookup = {local_temperature: 0, remote_temperature: 1, remote_source_offline: 2} as const;
type SonoffTemperatureSensorSelect = keyof typeof sonoffTemperatureSensorSelectLookup;
const sonoffTpWgzbaTemperatureSensorSelectValues = Object.keys(sonoffTemperatureSensorSelectLookup) as SonoffTemperatureSensorSelect[];
const sonoffTpWgzbaDefaultTemperatureSensorSelect: SonoffTemperatureSensorSelect = "remote_temperature";
const sonoffTpWgzbaTemporaryCommandModeLookup = {disabled: 0, boost: 1, timer: 2} as const;
const sonoffTpWgzbaTemporaryAttributeModeLookup = {disabled: 0xff, timer: 1, boost: 0} as const;
const sonoffTpWgzbaTemporaryModeStatusLookup = {
    0: "success",
    1: "fail",
    2: "invalid_mode",
    3: "invalid_duration",
    4: "invalid_temperature",
    5: "busy",
} as const;

const isSonoffTemporaryMode = (value: unknown): value is SonoffTemporaryMode => {
    return typeof value === "string" && sonoffTemporaryModeValues.includes(value as SonoffTemporaryMode);
};

const isSonoffTemporaryModeDuration = (value: unknown): value is number => {
    return typeof value === "number" && value >= 1 && value <= 1440;
};

const isSonoffTemporaryModeTargetTemperature = (value: unknown): value is number => {
    return typeof value === "number" && value >= 5 && value <= 30;
};

const applySonoffTemporaryModeBoost = (state: SonoffTemporaryModeState): SonoffTemporaryModeState => {
    if (state.mode !== "boost") return state;
    return {
        mode: state.mode,
        duration: Math.min(180, state.duration),
        targetTemperature: 30,
    };
};

//add default value
const getSonoffTemporaryModeState = (state: KeyValueAny): SonoffTemporaryModeState => {
    const mode = isSonoffTemporaryMode(state.temporary_mode_mode) ? state.temporary_mode_mode : sonoffTemporaryModeDefaults.mode;
    const duration = isSonoffTemporaryModeDuration(state.temporary_mode_duration)
        ? state.temporary_mode_duration
        : mode === "boost"
          ? 5
          : sonoffTemporaryModeDefaults.duration;
    const targetTemperature = isSonoffTemporaryModeTargetTemperature(state.temporary_mode_target_temperature)
        ? state.temporary_mode_target_temperature
        : sonoffTemporaryModeDefaults.targetTemperature;
    return applySonoffTemporaryModeBoost({mode, duration, targetTemperature});
};

const getSonoffTemporaryModeResult = (state: SonoffTemporaryModeState): KeyValueAny => {
    return {
        temporary_mode_mode: state.mode,
        temporary_mode_duration: state.duration,
        temporary_mode_target_temperature: state.targetTemperature,
    };
};

const resolveSonoffTemporaryModeSet = (
    meta: Tz.Meta,
    property: string,
    value: unknown,
): {state: SonoffTemporaryModeState; modeWasProvided: boolean} => {
    const lastState = getSonoffTemporaryModeState(meta.state);
    const message = {...meta.message, [property]: value};

    const mode = message.temporary_mode_mode ?? lastState.mode;
    const modeWasProvided = message.temporary_mode_mode !== undefined;
    const duration =
        message.temporary_mode_duration ??
        (isSonoffTemporaryModeDuration(meta.state.temporary_mode_duration)
            ? meta.state.temporary_mode_duration
            : mode === "boost"
              ? 5
              : lastState.duration);
    const targetTemperature = message.temporary_mode_target_temperature ?? lastState.targetTemperature;

    if (!isSonoffTemporaryMode(mode)) {
        throw new Error(`Invalid temporary_mode_mode: expected disabled, timer or boost, got ${mode}`);
    }
    if (!isSonoffTemporaryModeDuration(duration)) {
        throw new Error(`Invalid temporary_mode_duration: expected value between 1-1440 (inclusive), got ${duration}`);
    }
    if (!isSonoffTemporaryModeTargetTemperature(targetTemperature)) {
        throw new Error(`Invalid temporary_mode_target_temperature: expected value between 5-30 (inclusive), got ${targetTemperature}`);
    }

    const state = applySonoffTemporaryModeBoost({mode, duration, targetTemperature});

    return {state, modeWasProvided};
};

const resolveSonoffTemporaryModeReport = (
    cachedState: KeyValueAny,
    reportedMode: unknown,
    reportedDuration: unknown,
    reportedTargetTemperature: unknown,
): SonoffTemporaryModeState => {
    const state = getSonoffTemporaryModeState({
        ...cachedState,
        temporary_mode_mode: isSonoffTemporaryMode(reportedMode) ? reportedMode : cachedState.temporary_mode_mode,
        temporary_mode_duration: isSonoffTemporaryModeDuration(reportedDuration) ? reportedDuration : cachedState.temporary_mode_duration,
    });
    if (state.mode === "timer" && isSonoffTemporaryModeTargetTemperature(reportedTargetTemperature)) {
        state.targetTemperature = reportedTargetTemperature;
    }
    return applySonoffTemporaryModeBoost(state);
};
const sonoffTpWgzbaNtcTemperatureStatusLookup = {
    32768: "invalid_unknown",
    33024: "not_connected",
    33280: "short_circuit",
    33536: "adc_invalid",
} as const;
const sonoffTpWgzbaNtcTemperatureMinimumRaw = -27315;
const sonoffTpWgzbaOverheatProtectionTemperatureRange = {min: 20, max: 50, step: 0.5};
const sonoffTpWgzbaTemperatureControlHistoryValueOffset = 9;
const sonoffTpWgzbaTemperatureControlHistoryCacheTimeoutMs = 30 * 1000;

const sonoffTpWgzbaNtcSensorStatusValues = ["ok", ...Object.values(sonoffTpWgzbaNtcTemperatureStatusLookup)];

/**
 * Split the raw NTC attribute into a temperature and a sensor status.
 * The device reports either a temperature (0.01 °C) or a reserved fault code on the same attribute;
 * on a fault the temperature is `null` so Home Assistant shows it as unknown.
 */
const parseSonoffTpWgzbaNtcTemperature = (value: unknown): {temperature: number | null; status: string} => {
    utils.assertNumber(value, "currentNtcTemperature");
    const rawValue = value & 0xffff;
    const status = sonoffTpWgzbaNtcTemperatureStatusLookup[rawValue as keyof typeof sonoffTpWgzbaNtcTemperatureStatusLookup];
    if (status !== undefined) return {temperature: null, status};

    const signedValue = rawValue >= 0x8000 ? rawValue - 0x10000 : rawValue;
    if (signedValue < sonoffTpWgzbaNtcTemperatureMinimumRaw) {
        return {temperature: null, status: sonoffTpWgzbaNtcTemperatureStatusLookup[32768]};
    }

    return {temperature: signedValue / sonoffTpWgzbaTemperatureScale, status: "ok"};
};

type SonoffTrvzbtTemperatureControlHistoryType = "day" | "month" | "half_year";

type SonoffTrvzbtTemperatureControlHistoryRequest = {
    type: SonoffTrvzbtTemperatureControlHistoryType;
    startDevice: number;
    endDevice: number;
    startUTC: number;
    endUTC: number;
    displayOffsetSeconds: number;
    offsetSeconds: number;
    timeRange: {start: string; end: string};
    updatedAt: number;
};

type SonoffTrvzbtTemperatureControlHistoryDataPoint = {
    value: number;
    startTime: string;
    endTime: string;
};

type SonoffTrvzbtTemperatureControlHistoryState = {
    total: number;
    packets: Record<
        number,
        {
            current: number;
            dataType: number;
            values: number[];
        }
    >;
    updatedAt: number;
};

const sonoffTrvzbtScheduleActiveNumCache = new Map<string, number>();
const sonoffTrvzbtScheduleSelectedNumCache = new Map<string, number>();
const sonoffTrvzbtTemperatureControlHistoryReqCache: Record<string, Record<number, SonoffTrvzbtTemperatureControlHistoryRequest>> = {};
const sonoffTrvzbtTemperatureControlHistoryRespCache: Record<string, SonoffTrvzbtTemperatureControlHistoryState> = {};
const sonoffTpWgzbaScheduleActiveNumCache = new Map<string, number>();
const sonoffTpWgzbaScheduleSelectedNumCache = new Map<string, number>();
const sonoffTpWgzbaTemperatureControlHistoryReqCache: Record<string, Record<number, SonoffTrvzbtTemperatureControlHistoryRequest>> = {};
const sonoffTpWgzbaTemperatureControlHistoryRespCache: Record<string, SonoffTrvzbtTemperatureControlHistoryState> = {};

const getValidSonoffTrvzbtScheduleGroupNum = (value: unknown): number | undefined => {
    const scheduleGroup = Number(value);

    if (
        !Number.isInteger(scheduleGroup) ||
        scheduleGroup < sonoffTrvzbtScheduleGroupInternalRange.min ||
        scheduleGroup > sonoffTrvzbtScheduleGroupInternalRange.max
    ) {
        return;
    }

    return scheduleGroup;
};

const getValidSonoffTrvzbtSchedulePublicGroup = (value: unknown): SonoffTrvzbtSchedulePublicGroup | undefined => {
    const scheduleGroup = String(value);

    if (!(scheduleGroup in sonoffTrvzbtScheduleGroupLookup)) {
        return;
    }

    return scheduleGroup as SonoffTrvzbtSchedulePublicGroup;
};

const assertSonoffTrvzbtSchedulePublicGroup = (value: unknown, key: string): SonoffTrvzbtSchedulePublicGroup => {
    const scheduleGroup = getValidSonoffTrvzbtSchedulePublicGroup(value);
    if (scheduleGroup === undefined) {
        throw new Error(`Invalid ${key}: expected one of ${Object.keys(sonoffTrvzbtScheduleGroupLookup).join(", ")}, got ${value}`);
    }

    return scheduleGroup;
};

const toSonoffTrvzbtSchedulePublicGroup = (scheduleGroup: number): SonoffTrvzbtSchedulePublicGroup => {
    return String(scheduleGroup + 1) as SonoffTrvzbtSchedulePublicGroup;
};

const toSonoffTrvzbtScheduleInternalGroup = (scheduleGroup: SonoffTrvzbtSchedulePublicGroup): number => {
    return sonoffTrvzbtScheduleGroupLookup[scheduleGroup];
};

const getSonoffTrvzbtDeviceCacheKey = (endpoint?: Zh.Endpoint | null, device?: Zh.Device | null): string | undefined => {
    if (device?.ieeeAddr) return device.ieeeAddr;

    return endpoint?.getDevice?.()?.ieeeAddr;
};

const getSonoffTrvzbtTemperatureControlHistoryCacheKey = (endpoint?: Zh.Endpoint | null, device?: Zh.Device | null): string | undefined => {
    return getSonoffTrvzbtDeviceCacheKey(endpoint, device);
};

const getSonoffTrvzbtTemperatureControlHistoryRespCacheKey = (cacheKey: string, subCmd: number): string => {
    return `${cacheKey}:${subCmd}`;
};

const clearSonoffTrvzbtTemperatureControlHistoryCache = (cacheKey: string, subCmd: number): void => {
    delete sonoffTrvzbtTemperatureControlHistoryRespCache[getSonoffTrvzbtTemperatureControlHistoryRespCacheKey(cacheKey, subCmd)];
    if (sonoffTrvzbtTemperatureControlHistoryReqCache[cacheKey]) {
        delete sonoffTrvzbtTemperatureControlHistoryReqCache[cacheKey][subCmd];
    }
};

const getSonoffTrvzbtTemperatureControlHistoryDisplayOffsetSeconds = (value: string): number | undefined => {
    if (value.endsWith("Z")) return 0;

    const matches = value.match(/([+-])(\d{2}):(\d{2})$/);
    if (!matches) return;

    const sign = matches[1] === "-" ? -1 : 1;
    return sign * (Number.parseInt(matches[2], 10) * 3600 + Number.parseInt(matches[3], 10) * 60);
};

const getSonoffTrvzbtTemperatureControlHistoryIntervalEnd = (
    type: SonoffTrvzbtTemperatureControlHistoryType,
    startSec: number,
    offsetSeconds: number,
): number => {
    if (type === "day") return startSec + 3600;
    if (type === "month") return startSec + 86400;

    return shiftUtcSecondsByOffsetMonths(startSec, 1, offsetSeconds);
};

const buildSonoffTrvzbtTemperatureControlHistoryData = (
    type: SonoffTrvzbtTemperatureControlHistoryType,
    values: number[],
    request: SonoffTrvzbtTemperatureControlHistoryRequest,
): SonoffTrvzbtTemperatureControlHistoryDataPoint[] => {
    const records: SonoffTrvzbtTemperatureControlHistoryDataPoint[] = [];
    let intervalStartSec = request.startUTC;

    for (const value of values) {
        const intervalEndSec = getSonoffTrvzbtTemperatureControlHistoryIntervalEnd(type, intervalStartSec, request.displayOffsetSeconds);
        if (!Number.isNaN(value)) {
            records.push({
                value,
                startTime: formatUtcSecondsToIsoWithOffset(intervalStartSec, request.displayOffsetSeconds),
                endTime: formatUtcSecondsToIsoWithOffset(intervalEndSec, request.displayOffsetSeconds),
            });
        }
        intervalStartSec = intervalEndSec;
    }

    return records;
};

const formatSonoffTrvzbtTemperatureControlHistoryOutputData = (records: SonoffTrvzbtTemperatureControlHistoryDataPoint[]) => {
    return records.map((record) => ({
        value: record.value,
        start_time: record.startTime,
        end_time: record.endTime,
    }));
};

const buildSonoffTrvzbtTemperatureControlHistoryResult = (
    request: SonoffTrvzbtTemperatureControlHistoryRequest,
    state: SonoffTrvzbtTemperatureControlHistoryState,
) => {
    const packets = Object.values(state.packets).sort((a, b) => a.current - b.current);
    const valuesByDataType: Record<number, number[]> = {};

    for (const historyPacket of packets) {
        valuesByDataType[historyPacket.dataType] ??= [];
        valuesByDataType[historyPacket.dataType].push(...historyPacket.values);
    }

    return {
        type: request.type,
        time_range: request.timeRange,
        temperature_data: formatSonoffTrvzbtTemperatureControlHistoryOutputData(
            buildSonoffTrvzbtTemperatureControlHistoryData(request.type, valuesByDataType[0x00] ?? [], request),
        ),
        heat_percentage_data: formatSonoffTrvzbtTemperatureControlHistoryOutputData(
            buildSonoffTrvzbtTemperatureControlHistoryData(request.type, valuesByDataType[0x01] ?? [], request),
        ),
        target_temperature_data: formatSonoffTrvzbtTemperatureControlHistoryOutputData(
            buildSonoffTrvzbtTemperatureControlHistoryData(request.type, valuesByDataType[0x02] ?? [], request),
        ),
    };
};

const isSonoffTrvzbtTemperatureControlHistoryComplete = (state: SonoffTrvzbtTemperatureControlHistoryState): boolean => {
    return (
        Object.keys(state.packets).length === state.total &&
        Array.from({length: state.total}, (_, index) => state.packets[index] !== undefined).every(Boolean)
    );
};

const formatSonoffTrvzbtFaultCode = (value: unknown): string => {
    logger.info(`TRV-ZBT formatSonoffTrvzbtFaultCode input: value=${value} (type=${typeof value})`, NS);
    const faultCode = Number(value);
    if (!Number.isInteger(faultCode) || faultCode < 0 || faultCode > 0xffffffff) {
        logger.info(`TRV-ZBT formatSonoffTrvzbtFaultCode result: "unknown" (invalid input)`, NS);
        return "unknown";
    }

    const rawValue = faultCode >>> 0;
    // Strip protocol header: bits 0-15 are the 2-byte fault data (V),
    // bits 16-23 are the length byte (L), bits 24-31 are the marker 0x0A.
    const faultBits = rawValue & 0xffff;
    const descriptions: string[] = Object.entries(sonoffTrvzbtFaultCodeLookup)
        .filter(([bit]) => (faultBits & (1 << Number(bit))) !== 0)
        .map(([, description]) => description);

    logger.info(
        `TRV-ZBT formatSonoffTrvzbtFaultCode: rawValue=${rawValue} (0x${rawValue.toString(16).padStart(8, "0")}), faultBits=${faultBits} (0x${faultBits.toString(16).padStart(4, "0")}), matchedBits=${JSON.stringify(descriptions)}`,
        NS,
    );

    if (descriptions.length === 0) {
        const result = faultBits === 0 ? "none" : "unknown";
        logger.info(`TRV-ZBT formatSonoffTrvzbtFaultCode result: "${result}" (no known bits matched)`, NS);
        return result;
    }

    if ((faultBits & ~sonoffTrvzbtKnownFaultCodeMask) !== 0) {
        descriptions.push("unknown");
    }

    const result = descriptions.join(", ");
    logger.info(`TRV-ZBT formatSonoffTrvzbtFaultCode result: "${result}"`, NS);
    return result;
};

const formatMotorTravelCalibrationStatus = (value: unknown): string => {
    return Number(value) === 0x00 ? "success" : "fail";
};

const cacheSonoffTrvzbtScheduleActiveNum = (activeNum: number, endpoint?: Zh.Endpoint | null, device?: Zh.Device | null): void => {
    const cacheKey = getSonoffTrvzbtDeviceCacheKey(endpoint, device);
    if (cacheKey) {
        sonoffTrvzbtScheduleActiveNumCache.set(cacheKey, activeNum);
    }
};

const cacheSonoffTrvzbtScheduleSelectedNum = (selectedNum: number, endpoint?: Zh.Endpoint | null, device?: Zh.Device | null): void => {
    const cacheKey = getSonoffTrvzbtDeviceCacheKey(endpoint, device);
    if (cacheKey) {
        sonoffTrvzbtScheduleSelectedNumCache.set(cacheKey, selectedNum);
    }
};

const getCachedSonoffTrvzbtScheduleActiveNum = (endpoint?: Zh.Endpoint | null, device?: Zh.Device | null): number | undefined => {
    const cacheKey = getSonoffTrvzbtDeviceCacheKey(endpoint, device);

    return cacheKey ? sonoffTrvzbtScheduleActiveNumCache.get(cacheKey) : undefined;
};

const getCachedSonoffTrvzbtScheduleSelectedNum = (endpoint?: Zh.Endpoint | null, device?: Zh.Device | null): number | undefined => {
    const cacheKey = getSonoffTrvzbtDeviceCacheKey(endpoint, device);

    return cacheKey ? sonoffTrvzbtScheduleSelectedNumCache.get(cacheKey) : undefined;
};

const getSonoffTrvzbtScheduleSelectedNum = (endpoint?: Zh.Endpoint | null, device?: Zh.Device | null): number => {
    return getCachedSonoffTrvzbtScheduleSelectedNum(endpoint, device) ?? getCachedSonoffTrvzbtScheduleActiveNum(endpoint, device) ?? 0;
};

const getSonoffTrvzbtEndpoint = (entity: Zh.Endpoint | Zh.Group): Zh.Endpoint | undefined => {
    return "read" in entity && typeof entity.read === "function" ? (entity as Zh.Endpoint) : undefined;
};

const readSonoffTrvzbtScheduleActiveNum = async (entity: Zh.Endpoint | Zh.Group, device: Zh.Device | undefined, reason: string): Promise<number> => {
    const endpoint = getSonoffTrvzbtEndpoint(entity);

    if (endpoint) {
        try {
            const readResult = await endpoint.read<"customSonoffTrvzbt", SonoffTrvzbt>("customSonoffTrvzbt", ["weeklyScheduleActiveNum"]);
            const activeNum = getValidSonoffTrvzbtScheduleGroupNum(readResult.weeklyScheduleActiveNum);
            if (activeNum !== undefined) {
                cacheSonoffTrvzbtScheduleActiveNum(activeNum, endpoint, device);
                logger.info(`TRV-ZBT ${reason}: active schedule group=${toSonoffTrvzbtSchedulePublicGroup(activeNum)}`, NS);
                return activeNum;
            }

            logger.warning(`TRV-ZBT ${reason}: invalid active schedule group=${readResult.weeklyScheduleActiveNum}`, NS);
        } catch (error) {
            logger.warning(`TRV-ZBT ${reason}: read active schedule group failed, ${error}`, NS);
        }
    }

    return getCachedSonoffTrvzbtScheduleActiveNum(endpoint, device) ?? 0;
};

const getSonoffTrvzbtScheduleNumFromMessage = (
    entity: Zh.Endpoint | Zh.Group,
    device: Zh.Device | undefined,
    message: Record<string, unknown> | null,
): number => {
    const endpoint = getSonoffTrvzbtEndpoint(entity);
    const selectedGroup = message?.schedule_group_to_edit;
    if (selectedGroup !== undefined) {
        const publicGroup = assertSonoffTrvzbtSchedulePublicGroup(selectedGroup, "schedule_group_to_edit");
        const selectedNum = toSonoffTrvzbtScheduleInternalGroup(publicGroup);
        cacheSonoffTrvzbtScheduleSelectedNum(selectedNum, endpoint, device);
        return selectedNum;
    }

    return getSonoffTrvzbtScheduleSelectedNum(endpoint, device);
};

const formatSonoffTrvzbtPayload = (payload: Iterable<number>): string => {
    return `[${Array.from(payload)
        .map((byte) => `0x${byte.toString(16).padStart(2, "0")}`)
        .join(", ")}]`;
};

const shouldMirrorSonoffTrvzbtSelectedSchedule = (
    scheduleNum: number,
    meta: Fz.Meta,
    endpoint?: Zh.Endpoint | null,
    device?: Zh.Device | null,
): boolean => {
    return scheduleNum === getSonoffTrvzbtScheduleSelectedNum(endpoint, device ?? meta.device);
};

const parseSonoffTrvzbtScheduleString = (scheduleValue: string, dayName: string) => {
    const transitionRegex = /^(0[0-9]|1[0-9]|2[0-3]):([0-5][0-9])\/(\d+(?:\.\d{1,2})?)$/;
    const rawTransitions = scheduleValue.trim().split(/\s+/).sort();

    if (rawTransitions.length > 12) {
        throw new Error(`Invalid schedule for ${dayName}: days must have no more than 12 transitions`);
    }

    const transitions: SonoffTrvzbtScheduleTransition[] = [];
    for (const transition of rawTransitions) {
        const matches = transition.match(transitionRegex);
        if (!matches) {
            throw new Error(
                `Invalid schedule for ${dayName}: transitions must be in format HH:mm/temperature (e.g. 12:00/15.5), found: ${transition}`,
            );
        }

        const hour = Number.parseInt(matches[1], 10);
        const mins = Number.parseInt(matches[2], 10);
        const temp = Number.parseFloat(matches[3]);
        if (temp < sonoffTrvzbtTargetTemperatureRange.min || temp > sonoffTrvzbtTargetTemperatureRange.max) {
            throw new Error(
                `Invalid schedule for ${dayName}: temperature value must be between ${sonoffTrvzbtTargetTemperatureRange.min}-${sonoffTrvzbtTargetTemperatureRange.max} (inclusive), found: ${temp}`,
            );
        }

        transitions.push({
            transitionTime: hour * 60 + mins,
            heatSetpoint: Math.round(temp * 100),
        });
    }

    if (transitions[0].transitionTime !== 0) {
        throw new Error(`Invalid schedule for ${dayName}: the first transition of each day should start at 00:00`);
    }

    return {numoftrans: rawTransitions.length, transitions};
};

const isValidSonoffTrvzbtScheduleTransition = ({transitionTime, heatSetpoint}: SonoffTrvzbtScheduleTransition): boolean => {
    const temperature = heatSetpoint / 100;

    return (
        Number.isInteger(transitionTime) &&
        transitionTime >= 0 &&
        transitionTime < 24 * 60 &&
        temperature >= sonoffTrvzbtTargetTemperatureRange.min &&
        temperature <= sonoffTrvzbtTargetTemperatureRange.max
    );
};

const formatSonoffTrvzbtScheduleTransitions = (transitions: SonoffTrvzbtScheduleTransition[]): string => {
    return [...transitions]
        .filter(isValidSonoffTrvzbtScheduleTransition)
        .sort((a, b) => a.transitionTime - b.transitionTime || a.heatSetpoint - b.heatSetpoint)
        .map((transition) => {
            const hours = Math.floor(transition.transitionTime / 60);
            const minutes = transition.transitionTime % 60;
            return `${hours.toString().padStart(2, "0")}:${minutes.toString().padStart(2, "0")}/${transition.heatSetpoint / 100}`;
        })
        .join(" ");
};

const getSonoffTrvzbtDayBit = (dayName: string): number => {
    const dayKey = utils.getKey(constants.thermostatDayOfWeek, dayName, null);
    if (dayKey === null) {
        throw new Error(`Invalid schedule: invalid day name, found: ${dayName}`);
    }
    return Number(dayKey);
};

const getSonoffTrvzbtScheduleDayNames = (dayofweek: number): SonoffTrvzbtScheduleDayName[] => {
    return sonoffTrvzbtScheduleDays.filter((day) => (dayofweek & (1 << getSonoffTrvzbtDayBit(day))) !== 0);
};

const buildSonoffTrvzbtSchedulePayload = (scheduleNum: number, dayofweek: number, transitions: SonoffTrvzbtScheduleTransition[]): number[] => {
    const payload = [0x01, 0x01, scheduleNum, transitions.length, dayofweek, 0x01];
    for (const transition of transitions) {
        payload.push(transition.transitionTime & 0xff, (transition.transitionTime >> 8) & 0xff);
        payload.push(transition.heatSetpoint & 0xff, (transition.heatSetpoint >> 8) & 0xff);
    }
    return payload;
};

const sendSonoffTrvzbtScheduleReadCommand = async (entity: Zh.Endpoint | Zh.Group, scheduleNum: number, reason: string): Promise<void> => {
    const payload = [0x01, 0x00, scheduleNum];
    logger.info(
        `TRV-ZBT ${reason} scheduleGroup group=${toSonoffTrvzbtSchedulePublicGroup(scheduleNum)} payload=${formatSonoffTrvzbtPayload(payload)}`,
        NS,
    );
    await entity.command<"customSonoffTrvzbt", "scheduleGroup", SonoffTrvzbt>(
        "customSonoffTrvzbt",
        "scheduleGroup",
        {data: payload},
        disableDefaultResponseOptions,
    );
};

const getValidSonoffTpWgzbaScheduleGroupNum = (value: unknown): number | undefined => {
    const scheduleGroup = Number(value);
    if (
        !Number.isInteger(scheduleGroup) ||
        scheduleGroup < sonoffTpWgzbaScheduleGroupInternalRange.min ||
        scheduleGroup > sonoffTpWgzbaScheduleGroupInternalRange.max
    ) {
        return;
    }

    return scheduleGroup;
};

const getValidSonoffTpWgzbaSchedulePublicGroup = (value: unknown): keyof typeof sonoffTpWgzbaScheduleGroupLookup | undefined => {
    const scheduleGroup = String(value);
    if (!(scheduleGroup in sonoffTpWgzbaScheduleGroupLookup)) return;

    return scheduleGroup as keyof typeof sonoffTpWgzbaScheduleGroupLookup;
};

const assertSonoffTpWgzbaSchedulePublicGroup = (value: unknown, key: string): keyof typeof sonoffTpWgzbaScheduleGroupLookup => {
    const scheduleGroup = getValidSonoffTpWgzbaSchedulePublicGroup(value);
    if (scheduleGroup === undefined) {
        throw new Error(`Invalid ${key}: expected one of ${Object.keys(sonoffTpWgzbaScheduleGroupLookup).join(", ")}, got ${value}`);
    }

    return scheduleGroup;
};

const toSonoffTpWgzbaSchedulePublicGroup = (scheduleGroup: number): string => `${scheduleGroup + 1}`;

const toSonoffTpWgzbaScheduleInternalGroup = (scheduleGroup: keyof typeof sonoffTpWgzbaScheduleGroupLookup): number => {
    return sonoffTpWgzbaScheduleGroupLookup[scheduleGroup];
};

const getSonoffTpWgzbaTemperatureControlHistoryCacheKey = (endpoint?: Zh.Endpoint | null, device?: Zh.Device | null): string | undefined => {
    return getSonoffTrvzbtDeviceCacheKey(endpoint, device);
};

const getSonoffTpWgzbaTemperatureControlHistoryRespCacheKey = (cacheKey: string, subCmd: number): string => {
    return `${cacheKey}:${subCmd}`;
};

const clearSonoffTpWgzbaTemperatureControlHistoryCache = (cacheKey: string, subCmd: number): void => {
    delete sonoffTpWgzbaTemperatureControlHistoryRespCache[getSonoffTpWgzbaTemperatureControlHistoryRespCacheKey(cacheKey, subCmd)];
    if (sonoffTpWgzbaTemperatureControlHistoryReqCache[cacheKey]) {
        delete sonoffTpWgzbaTemperatureControlHistoryReqCache[cacheKey][subCmd];
    }
};

const buildSonoffTpWgzbaTemperatureControlHistoryData = (
    type: SonoffTrvzbtTemperatureControlHistoryType,
    values: number[],
    request: SonoffTrvzbtTemperatureControlHistoryRequest,
): SonoffTrvzbtTemperatureControlHistoryDataPoint[] => {
    const records: SonoffTrvzbtTemperatureControlHistoryDataPoint[] = [];
    let intervalStartSec = request.startUTC;

    for (const value of values) {
        const intervalEndSec = getSonoffTrvzbtTemperatureControlHistoryIntervalEnd(type, intervalStartSec, request.displayOffsetSeconds);
        if (!Number.isNaN(value)) {
            records.push({
                value,
                startTime: formatUtcSecondsToIsoWithOffset(intervalStartSec, request.displayOffsetSeconds),
                endTime: formatUtcSecondsToIsoWithOffset(intervalEndSec, request.displayOffsetSeconds),
            });
        }
        intervalStartSec = intervalEndSec;
    }

    return records;
};

const buildSonoffTpWgzbaTemperatureControlHistoryResult = (
    request: SonoffTrvzbtTemperatureControlHistoryRequest,
    state: SonoffTrvzbtTemperatureControlHistoryState,
) => {
    const packets = Object.values(state.packets).sort((a, b) => a.current - b.current);
    const valuesByDataType: Record<number, number[]> = {};

    for (const historyPacket of packets) {
        valuesByDataType[historyPacket.dataType] ??= [];
        valuesByDataType[historyPacket.dataType].push(...historyPacket.values);
    }

    return {
        type: request.type,
        time_range: request.timeRange,
        temperature_data: formatSonoffTrvzbtTemperatureControlHistoryOutputData(
            buildSonoffTpWgzbaTemperatureControlHistoryData(request.type, valuesByDataType[0x00] ?? [], request),
        ),
        heat_percentage_data: formatSonoffTrvzbtTemperatureControlHistoryOutputData(
            buildSonoffTpWgzbaTemperatureControlHistoryData(request.type, valuesByDataType[0x01] ?? [], request),
        ),
        target_temperature_data: formatSonoffTrvzbtTemperatureControlHistoryOutputData(
            buildSonoffTpWgzbaTemperatureControlHistoryData(request.type, valuesByDataType[0x02] ?? [], request),
        ),
    };
};

const cacheSonoffTpWgzbaScheduleActiveNum = (activeNum: number, endpoint?: Zh.Endpoint | null, device?: Zh.Device | null): void => {
    const cacheKey = getSonoffTrvzbtDeviceCacheKey(endpoint, device);
    if (cacheKey) {
        sonoffTpWgzbaScheduleActiveNumCache.set(cacheKey, activeNum);
    }
};

const cacheSonoffTpWgzbaScheduleSelectedNum = (selectedNum: number, endpoint?: Zh.Endpoint | null, device?: Zh.Device | null): void => {
    const cacheKey = getSonoffTrvzbtDeviceCacheKey(endpoint, device);
    if (cacheKey) {
        sonoffTpWgzbaScheduleSelectedNumCache.set(cacheKey, selectedNum);
    }
};

const getCachedSonoffTpWgzbaScheduleActiveNum = (endpoint?: Zh.Endpoint | null, device?: Zh.Device | null): number | undefined => {
    const cacheKey = getSonoffTrvzbtDeviceCacheKey(endpoint, device);

    return cacheKey ? sonoffTpWgzbaScheduleActiveNumCache.get(cacheKey) : undefined;
};

const getCachedSonoffTpWgzbaScheduleSelectedNum = (endpoint?: Zh.Endpoint | null, device?: Zh.Device | null): number | undefined => {
    const cacheKey = getSonoffTrvzbtDeviceCacheKey(endpoint, device);

    return cacheKey ? sonoffTpWgzbaScheduleSelectedNumCache.get(cacheKey) : undefined;
};

const getSonoffTpWgzbaScheduleSelectedNum = (endpoint?: Zh.Endpoint | null, device?: Zh.Device | null): number => {
    return getCachedSonoffTpWgzbaScheduleSelectedNum(endpoint, device) ?? getCachedSonoffTpWgzbaScheduleActiveNum(endpoint, device) ?? 0;
};

const readSonoffTpWgzbaScheduleActiveNum = async (entity: Zh.Endpoint | Zh.Group, device: Zh.Device | undefined, reason: string): Promise<number> => {
    const endpoint = "read" in entity && typeof entity.read === "function" ? (entity as Zh.Endpoint) : undefined;

    if (endpoint) {
        try {
            const readResult = await endpoint.read<"customSonoffTpWgzba", SonoffTpWgzba>("customSonoffTpWgzba", ["weeklyScheduleActiveNum"]);
            const activeNum = getValidSonoffTpWgzbaScheduleGroupNum(readResult.weeklyScheduleActiveNum);
            if (activeNum !== undefined) {
                cacheSonoffTpWgzbaScheduleActiveNum(activeNum, endpoint, device);
                logger.info(`TP-WGZBA ${reason}: active schedule group=${toSonoffTpWgzbaSchedulePublicGroup(activeNum)}`, NS);
                return activeNum;
            }

            logger.warning(`TP-WGZBA ${reason}: invalid active schedule group=${readResult.weeklyScheduleActiveNum}`, NS);
        } catch (error) {
            logger.warning(`TP-WGZBA ${reason}: read active schedule group failed, ${error}`, NS);
        }
    }

    return getCachedSonoffTpWgzbaScheduleActiveNum(endpoint, device) ?? 0;
};

const getSonoffTpWgzbaScheduleNumFromMessage = (
    entity: Zh.Endpoint | Zh.Group,
    device: Zh.Device | undefined,
    message?: Record<string, unknown> | null,
): number => {
    const endpoint = "read" in entity && typeof entity.read === "function" ? (entity as Zh.Endpoint) : undefined;
    const selectedGroup = message?.schedule_group_to_edit;
    if (selectedGroup !== undefined) {
        const publicGroup = assertSonoffTpWgzbaSchedulePublicGroup(selectedGroup, "schedule_group_to_edit");
        const selectedNum = toSonoffTpWgzbaScheduleInternalGroup(publicGroup);
        cacheSonoffTpWgzbaScheduleSelectedNum(selectedNum, endpoint, device);
        return selectedNum;
    }

    return getSonoffTpWgzbaScheduleSelectedNum(endpoint, device);
};

const shouldMirrorSonoffTpWgzbaSelectedSchedule = (
    scheduleNum: number,
    meta: Fz.Meta,
    endpoint?: Zh.Endpoint | null,
    device?: Zh.Device | null,
): boolean => {
    return scheduleNum === getSonoffTpWgzbaScheduleSelectedNum(endpoint, device ?? meta.device);
};

const getSonoffStructNumber = (value: unknown, index: number, elmType?: number): number | undefined => {
    if (!Array.isArray(value)) return;

    const element = value[index] as SonoffStructElement | undefined;
    if (!element || (elmType !== undefined && element.elmType !== elmType)) return;
    if (typeof element.elmVal !== "number") return;

    return element.elmVal;
};

const buildSonoffStruct = (elmType: number, values: number[]): SonoffStructValue => {
    return values.map((elmVal) => ({elmType, elmVal}));
};

const parseSonoffTpWgzbaTimeValue = (value: unknown, key: string): number => {
    if (!utils.isString(value)) {
        throw new Error(`Invalid ${key}: expected HH:mm`);
    }

    const matches = value.match(/^([01][0-9]|2[0-3]):([0-5][0-9])$/);
    if (!matches) {
        throw new Error(`Invalid ${key}: expected HH:mm between 00:00 and 23:59`);
    }

    return Number.parseInt(matches[1], 10) * 60 + Number.parseInt(matches[2], 10);
};

const parseSonoffTpWgzbaTimePeriod = (value: unknown, key: string): [number, number] => {
    if (!utils.isString(value)) {
        throw new Error(`Invalid ${key}: expected HH:mm-HH:mm`);
    }

    const parts = value.split("-");
    if (parts.length !== 2) {
        throw new Error(`Invalid ${key}: expected HH:mm-HH:mm`);
    }

    if (parts[0] === parts[1]) {
        throw new Error(`Invalid ${key}: start time and end time must be different`);
    }

    return [parseSonoffTpWgzbaTimeValue(parts[0], `${key} start`), parseSonoffTpWgzbaTimeValue(parts[1], `${key} end`)];
};

const formatSonoffTpWgzbaTimeValue = (value: number): string => {
    const minutes = Math.max(0, Math.min(1439, value));
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;

    return `${hours.toString().padStart(2, "0")}:${mins.toString().padStart(2, "0")}`;
};

const getSonoffTpWgzbaOutputBit = (value: unknown, key: string): number | undefined => {
    if (value === undefined) return;
    if (typeof value === "string" && value in sonoffTpWgzbaRelayOutputLookup) {
        return sonoffTpWgzbaRelayOutputLookup[value as keyof typeof sonoffTpWgzbaRelayOutputLookup];
    }

    throw new Error(`Invalid ${key}: expected ${Object.keys(sonoffTpWgzbaRelayOutputLookup).join(" or ")}`);
};

const isSonoffTpWgzbaExternalTemperatureInput = (value: unknown): value is number => {
    return (
        utils.isNumber(value) &&
        Number.isFinite(value) &&
        value >= sonoffTpWgzbaExternalTemperatureInputRange.min &&
        value <= sonoffTpWgzbaExternalTemperatureInputRange.max
    );
};

const assertSonoffTpWgzbaExternalTemperatureInput = (value: unknown, key: string): number => {
    if (!isSonoffTpWgzbaExternalTemperatureInput(value)) {
        throw new Error(
            `Invalid ${key}: expected number between ${sonoffTpWgzbaExternalTemperatureInputRange.min}-${sonoffTpWgzbaExternalTemperatureInputRange.max} °C (inclusive), got ${value}`,
        );
    }

    return value;
};

const assertSonoffTemperatureSensorSelect = (value: unknown, key: string): SonoffTemperatureSensorSelect => {
    if (!utils.isString(value) || !sonoffTpWgzbaTemperatureSensorSelectValues.includes(value as SonoffTemperatureSensorSelect)) {
        throw new Error(`Invalid ${key}: expected ${sonoffTpWgzbaTemperatureSensorSelectValues.join(", ")}, got ${value}`);
    }

    return value as SonoffTemperatureSensorSelect;
};

const getSonoffTemperatureSensorSelect = (status: unknown): SonoffTemperatureSensorSelect | undefined => {
    if (status === 0x00) return "local_temperature";
    if (status === 0x01 || status === 0x03) return "remote_temperature";
    if (status === 0x02) return "remote_source_offline";
};

const sonoffTpWgzbaExternalTemperatureInputToRaw = (value: number): number => {
    return Math.round(value * sonoffTpWgzbaTemperatureScale);
};

const sonoffTpWgzbaRemoteTemperatureRawToExternalInput = (value: number): number => {
    return utils.precisionRound(value / sonoffTpWgzbaTemperatureScale, sonoffTpWgzbaExternalTemperatureInputRange.precision);
};

type SonoffTrvzbtRemoteTemperatureLinkage = "ON" | "OFF";

const assertSonoffTrvzbtRemoteTemperatureLinkage = (value: unknown, key: string): SonoffTrvzbtRemoteTemperatureLinkage => {
    if (value !== "ON" && value !== "OFF") {
        throw new Error(`Invalid ${key}: expected ON or OFF, got ${value}`);
    }

    return value;
};

const isSonoffTrvzbtRemoteSetpointTemperature = (value: unknown): value is number => {
    return (
        utils.isNumber(value) &&
        Number.isFinite(value) &&
        value >= sonoffTrvzbtRemoteSetpointTemperatureRange.min &&
        value <= sonoffTrvzbtRemoteSetpointTemperatureRange.max
    );
};

const assertSonoffTrvzbtRemoteSetpointTemperature = (value: unknown, key: string): number => {
    if (!isSonoffTrvzbtRemoteSetpointTemperature(value)) {
        throw new Error(
            `Invalid ${key}: expected number between ${sonoffTrvzbtRemoteSetpointTemperatureRange.min}-${sonoffTrvzbtRemoteSetpointTemperatureRange.max} °C (inclusive), got ${value}`,
        );
    }

    return value;
};

const parseSonoffTrvzbtRemoteTemperatureLinkage = (value: unknown): KeyValueAny | undefined => {
    const bytes = zclArrayValueToBytes(value);
    if (bytes === undefined || bytes.length < 3) return;

    const remoteAttributeCount = bytes[0] ?? 0;
    let offset = 3;
    let parsed = 0;

    while (offset + 1 < bytes.length && parsed < remoteAttributeCount) {
        const type = bytes[offset];
        const length = bytes[offset + 1] ?? 0;
        offset += 2;
        const end = offset + length;
        if (end > bytes.length) return;
        const data = bytes.slice(offset, end);
        offset = end;
        parsed++;

        if (type !== 0x02 || length !== 0x03) continue;

        const status = data[0];
        if (status === undefined || status < 0x00 || status > 0x03) return;
        const remoteTemperatureLinkage: SonoffTrvzbtRemoteTemperatureLinkage = status === 0x01 || status === 0x03 ? "ON" : "OFF";
        const remoteSetpointTemperature = Buffer.from(data.slice(1, 3)).readInt16LE(0) / sonoffTrvzbtRemoteSetpointTemperatureScale;

        const result: KeyValueAny = {
            remote_temperature_linkage: remoteTemperatureLinkage,
        };
        if (isSonoffTrvzbtRemoteSetpointTemperature(remoteSetpointTemperature)) {
            result.remote_setpoint_temperature = remoteSetpointTemperature;
        }
        return result;
    }
};

const buildSonoffTrvzbtRemoteTemperatureLinkage = (linkage: SonoffTrvzbtRemoteTemperatureLinkage, temperature: number): Uint8Array => {
    const payload = Buffer.from([0x01, 0x01, 0x00, 0x02, 0x03, linkage === "ON" ? 0x01 : 0x00, 0, 0]);
    payload.writeInt16LE(Math.round(temperature * sonoffTrvzbtRemoteSetpointTemperatureScale), 6);
    return payload;
};

const parseSonoffTpWgzbaRemoteAttributeLinkage = (value: unknown): KeyValueAny | undefined => {
    const bytes = zclArrayValueToBytes(value);
    if (bytes === undefined) return;
    const hasNoRemoteConfig = bytes.length >= 3 && bytes[0] === 0 && bytes.slice(3).every((byte) => byte === 0);
    if (bytes.length > 0 && (bytes.every((byte) => byte === 0) || hasNoRemoteConfig)) return {temperature_sensor_select: "local_temperature"};
    if (bytes.length < 3) return;

    const result: KeyValueAny = {};
    const remoteCfgNum = bytes[0] ?? 0;
    let offset = 3;
    let parsed = 0;

    while (offset + 1 < bytes.length && parsed < remoteCfgNum) {
        const type = bytes[offset];
        const length = bytes[offset + 1] ?? 0;
        offset += 2;
        const data = bytes.slice(offset, offset + length);
        offset += length;
        parsed++;

        if (type !== 0x01 || length !== 0x03 || data.length !== 0x03) continue;

        const temperatureSensorSelect = getSonoffTemperatureSensorSelect(data[0]);
        if (temperatureSensorSelect === undefined) continue;

        result.temperature_sensor_select = temperatureSensorSelect;
        result.external_temperature_input = sonoffTpWgzbaRemoteTemperatureRawToExternalInput(Buffer.from(data.slice(1, 3)).readInt16LE(0));
    }

    return Object.keys(result).length > 0 ? result : undefined;
};

const buildSonoffTpWgzbaRemoteAttributeLinkage = (temperatureSensorStatus: number, remoteTemperature: number): Uint8Array => {
    const payload = new Uint8Array(8);
    payload[0] = 0x01;
    payload[1] = 0x01;
    payload[2] = 0x00;
    payload[3] = 0x01;
    payload[4] = 0x03;
    payload[5] = temperatureSensorStatus;
    const temp = Buffer.alloc(2);
    temp.writeInt16LE(remoteTemperature, 0);
    payload[6] = temp[0];
    payload[7] = temp[1];

    return payload;
};

const sendSonoffTpWgzbaScheduleReadCommand = async (entity: Zh.Endpoint | Zh.Group, scheduleNum: number, reason: string): Promise<void> => {
    const payload = [0x01, 0x00, scheduleNum];
    logger.info(
        `TP-WGZBA ${reason} scheduleGroup group=${toSonoffTpWgzbaSchedulePublicGroup(scheduleNum)} payload=${formatSonoffTrvzbtPayload(payload)}`,
        NS,
    );
    await entity.command<"customSonoffTpWgzba", "scheduleGroup", SonoffTpWgzba>(
        "customSonoffTpWgzba",
        "scheduleGroup",
        {data: payload},
        disableDefaultResponseOptions,
    );
};

/**
 * Firmware feature gates for SONOFF devices.
 * Used to enable or keep legacy behavior based on the device firmware version.
 */
const featureGates = {
    basiczb1gsp_support_output_energy: firmwareSupportFeaturesVersion("1.3.0", "higher"),
    basiczb1gsp_legacy_read_consumption: firmwareSupportFeaturesVersion("1.3.0", "lower"),
    basiczb1gsp_legacy_on_off_reporting: firmwareSupportFeaturesVersion("1.0.5", "lower"),
    // Unknown firmware retains the legacy display controls, matching the original firmwareAtLeast fallback.
    snzb02dr2_legacy_remote_source: (device: Zh.Device): boolean => !featureGates.snzb02dr2_support_remote_source(device),
    snzb02dr2_support_remote_source: firmwareSupportFeaturesVersion("1.0.5", "higher"),
    trvzbt_support_valve_opening: firmwareSupportFeaturesVersion("1.1.6", "higher"),
    // Gate multiple remote temperature inputs, valve direct control, night mode, and holiday mode.
    trvzbl_support_iteration: firmwareSupportFeaturesVersion("1.0.5", "higher", {modelID: "TRV-ZBL"}),
    // Expose the legacy single remote temperature input below the same firmware threshold.
    trvzbl_support_single_temperature: firmwareSupportFeaturesVersion("1.0.5", "lower", {modelID: "TRV-ZBL"}),
    // Expose anti-stuck scheduling, holiday mode, radar occupancy and its timeout, and screen temperature selection.
    tpwgzba_support_iteration: firmwareSupportFeaturesVersion("1.0.6", "higher", {modelID: "TP-WGZBA"}),
    zbminir2_external_switch_actions: firmwareSupportFeaturesVersion("1.1.0", "higher", {modelID: "ZBMINIR2"}),
    zbminil2_external_switch_trigger_mode: firmwareSupportFeaturesVersion("1.0.19", "higher", {modelID: "ZBMINIL2"}),
    // Added in MINI-ZBRBS firmware 1.1.0 (0xFC11/0x5002).
    zbrbs_upper_limit_compensation: firmwareSupportFeaturesVersion("1.1.0", "higher", {modelID: "MINI-ZBRBS"}),
    zbrbs_single_switch_mode: firmwareSupportFeaturesVersion("1.2.0", "higher", {modelID: "MINI-ZBRBS"}),
    mini_zb2gs_external_switch_actions: firmwareSupportFeaturesVersion("1.1.2", "higher", {modelID: "MINI-ZB2GS"}),
    mini_zb2gsl_external_switch_actions: firmwareSupportFeaturesVersion("1.0.5", "higher", {modelID: "MINI-ZB2GS-L"}),
    snzb09p_support_chime: firmwareSupportFeaturesVersion("1.1.9", "higher", {modelID: "SNZB-09P"}),
    snzb09p_support_alarm_status: firmwareSupportFeaturesVersion("1.1.9", "higher", {modelID: "SNZB-09P"}),
    trvzb_support_screen_orientation: firmwareSupportFeaturesVersion("1.4.0", "higher", {modelID: "TRVZB"}),
    s60zbtp_support_child_lock: firmwareSupportFeaturesVersion("2.1.4", "higher"),
    // Single-channel SWV-ZF* supports unified units from 1.1.0; dual-channel SWV-ZF2 supports them from 1.0.9.
    swvzne_supports_unified_imperial_gallon: (device?: Zh.Device): boolean => {
        if (!device) return false;
        const minVersion = device.modelID === "SWV-ZF2" ? "1.0.9" : "1.1.0";
        return firmwareSupportFeaturesVersion(minVersion, "higher")(device);
    },
    zbm5_external_switch_actions: firmwareSupportFeaturesVersion("1.0.9", "higher"),
} satisfies Record<string, FirmwareFeatureGate>;

const basicZB1GSPConfigureReadAttributes = [
    "acCurrentCurrentValue",
    "acCurrentVoltageValue",
    "acCurrentPowerValue",
    0x7003,
    "outlet_control_protect",
    "totalEnergyConsumption",
    "energyToday",
    "energyMonth",
    "energyYesterday",
] satisfies (keyof SonoffEwelink["attributes"] | number)[];

// SNZB-09P: alarmSoundType got the chime presets (0x0a-0x0e) in firmware 1.1.9; the base presets work on all firmware.
const snzb09pAlarmSoundTypeBaseLookup = {
    siren_classic: 0x00,
    siren_steady: 0x01,
    siren_rising: 0x03,
    siren_warning: 0x05,
    siren_rapid: 0x06,
    siren_emergency: 0x08,
    tone_chirp: 0x02,
    tone_hi_lo: 0x04,
    tone_intermittent: 0x07,
    tone_pulse: 0x09,
};
const snzb09pAlarmSoundTypeChimeLookup = {
    chime_doorbell: 0x0a,
    chime_classic_clock: 0x0b,
    chime_electronic_clock: 0x0c,
    chime_bright: 0x0d,
    chime_soft: 0x0e,
};

const fzLocal = {
    key_action_event: {
        cluster: "customSonoffSnzb01m",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            if ("keyActionEvent" in msg.data) {
                const event = utils.getFromLookup(msg.data.keyActionEvent, {1: "single", 2: "double", 3: "long", 4: "triple"});
                return {action: `${event}_button_${msg.endpoint.ID}`};
            }
        },
    } satisfies Fz.Converter<"customSonoffSnzb01m", SonoffSnzb01m, ["attributeReport", "readResponse"]>,
    router_config: {
        cluster: "genLevelCtrl",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            const result: KeyValue = {};
            if (msg.data.currentLevel !== undefined) {
                result.light_indicator_level = msg.data.currentLevel;
            }
        },
    } satisfies Fz.Converter<"genLevelCtrl", undefined, ["attributeReport", "readResponse"]>,
    on_off_clear_electricity: {
        cluster: "genOnOff",
        type: ["attributeReport", "readResponse"],
        options: [exposes.options.state_action()],
        convert: (model, msg, publish, options, meta) => {
            // Device keeps reporting a acCurrentPowerValue after turning OFF.
            // Make sure power = 0 when turned OFF
            // https://github.com/Koenkk/zigbee2mqtt/issues/28470
            let result = fz.on_off.convert(model, msg, publish, options, meta) as KeyValueAny;
            if (msg.data.onOff === 0) {
                result = {...result, power: 0, current: 0};
            }
            return result;
        },
    } satisfies Fz.Converter<"genOnOff", undefined, ["attributeReport", "readResponse"]>,
    snzb_09p_alert: {
        cluster: "customClusterEwelink",
        type: ["commandAlertCommand", "raw"],
        convert: (model, msg, publish, options, meta) => {
            let data: Buffer | undefined;
            if (msg.type === "raw") {
                if (!(msg.data instanceof Buffer) || msg.data.length < 5 || msg.data[2] !== 0x0f) {
                    return;
                }

                data = msg.data.subarray(3);
            } else {
                if (!("data" in msg.data)) {
                    return;
                }

                data = Buffer.isBuffer(msg.data.data) ? msg.data.data : Buffer.from(msg.data.data);
            }

            if (!data || data.length < 2 || data[0] !== 4) {
                return;
            }

            const alarmType = ({0: "none", 1: "manual", 2: "scene"} as const)[data[1] as 0 | 1 | 2];
            if (alarmType == null) {
                return;
            }
            return {alarm_type: alarmType, siren_on: alarmType === "none" ? "OFF" : "ON"};
        },
    } satisfies Fz.Converter<"customClusterEwelink", SonoffSnzb09p, ["commandAlertCommand", "raw"]>,
    snzb_09p_alarm_status: {
        cluster: "customClusterEwelink",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            const status = msg.data.alarmStatus;
            if (status !== 0 && status !== 1 && status !== 2) {
                return;
            }

            const alarmType = ({0: "none", 1: "manual", 2: "scene"} as const)[status as 0 | 1 | 2];
            return {alarm_type: alarmType, siren_on: alarmType === "none" ? "OFF" : "ON"};
        },
    } satisfies Fz.Converter<"customClusterEwelink", SonoffSnzb09p, ["attributeReport", "readResponse"]>,
    // biome-ignore lint/style/useNamingConvention: ignored using `--suppress`
    SNZB02_temperature: {
        cluster: "msTemperatureMeasurement",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            const temperature = msg.data.measuredValue / 100.0;

            // https://github.com/Koenkk/zigbee2mqtt/issues/13640
            // SNZB-02 reports stranges values sometimes
            if (temperature > -33 && temperature < 100) {
                const property = utils.postfixWithEndpointName("temperature", msg, model, meta);
                return {[property]: temperature};
            }
        },
    } satisfies Fz.Converter<"msTemperatureMeasurement", undefined, ["attributeReport", "readResponse"]>,
    // Implement special battery handling for the SNZB-09P.
    snzb_09p_battery: {
        cluster: "genPowerCfg",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            const rawPercentage = msg.data.batteryPercentageRemaining;

            if (rawPercentage === undefined || rawPercentage >= 255) {
                return;
            }

            const battery = utils.precisionRound(rawPercentage / 2, 2);

            if (meta.state.power_supply_mode === "external" && battery !== 100) {
                // External power mode only accepts a 100% battery report.
                // Returning nothing preserves the existing battery state.
                return;
            }

            return {battery};
        },
    } satisfies Fz.Converter<"genPowerCfg", undefined, ["attributeReport", "readResponse"]>,
};

const tzLocal = {
    on_off_fixed_on_time: {
        ...tz.on_off,
        convertSet: async (entity, key, value, meta) => {
            // https://github.com/Koenkk/zigbee2mqtt/issues/27980
            const localMeta = meta;
            if (localMeta.message.on_time != null) {
                utils.assertNumber(localMeta.message.on_time, "on_time");
                localMeta.message = {...localMeta.message, on_time: localMeta.message.on_time / 10};
            }
            return await tz.on_off.convertSet(entity, key, value, localMeta);
        },
    } satisfies Tz.Converter,
    snzb_09p_alert: {
        key: ["siren_on"],
        convertSet: async (entity, key, value, meta) => {
            const device = meta.device;
            const message = meta.message;
            if (!device) return;
            const endpoint = device.getEndpoint(1);
            if (!endpoint) return;

            let payload: Buffer;

            if (message.siren_on === "ON") {
                payload = Buffer.from([0]);
            } else {
                payload = Buffer.from([1]);
            }

            await endpoint.command<"customClusterEwelink", "alertCommand", SonoffSnzb09p>(
                "customClusterEwelink",
                "alertCommand",
                {data: payload},
                {disableDefaultResponse: true},
            );
            if (key === "siren_on") {
                return {state: {siren_on: value === "ON" || value === true ? "ON" : "OFF"}};
            }
            return {};
        },
    } satisfies Tz.Converter,
};

type ExternalSwitchTypeCfgAgs = {
    endpointNames?: string[];
    values?: ("edge" | "pulse" | "following(off)" | "following(on)")[];
};
type ExternalInchingAgs = {
    endpointNames?: string[];
};

export interface SonoffEwelink {
    attributes: {
        childLock: number;
        networkLed: number;
        backLight: number;
        faultCode: number;
        radioPower: number;
        radioPowerWithManuCode: number;
        delayedPowerOnState: number;
        delayedPowerOnTime: number;
        externalTriggerMode: number;
        detachRelayMode: number;
        deviceWorkMode: number;
        detachRelayMode2: number;
        detachRelayActionEvent: number;
        pulseFastClickEnableBitmap: number;
        motorTravelCalibrationAction: number;
        upperLimitCompensation: number[] | string;
        lackWaterCloseValveTimeout: number;
        motorTravelCalibrationStatus: number;
        motorRunStatus: number;
        singleSwitchMode: number;
        acCurrentCurrentValue: number;
        acCurrentVoltageValue: number;
        acCurrentPowerValue: number;
        // biome-ignore lint/style/useNamingConvention: TODO
        outlet_control_protect: number;
        energyToday: number;
        energyMonth: number;
        energyYesterday: number;
        setCalibrationAction: number[];
        calibrationStatus: number;
        calibrationProgress: number;
        minBrightnessThreshold: number;
        maxBrightnessThreshold: number;
        transitionTime: number;
        levelForCalibration: number;
        dimmingLightRate: number;
        programmableStepperSequence: number[];
        acCurrentMaxOverloadEnable: number;
        acCurrentMaxOverload: number;
        acVoltageMaxOverloadEnable: number;
        acVoltageMaxOverload: number;
        acPowerMaxOverloadEnable: number;
        acPowerMaxOverload: number;
        scenePowerReportValue: number;
        localFastSceneConfiguration: number[];
        acCurrentOutputPowerValue: number;
        outputEnergyToday: number;
        outputEnergyMonth: number;
        dailyElectricityCost: number;
        monthlyElectricityCost: number;
        dailyRunTime: number;
        totalRunTime: number;
        voltageFrequency: number;
        totalEnergyConsumption: number;
        totalOutputEnergyConsumption: number;
        currentElectricalPriceList: number[];
        nextElectricalPriceList: number[];
        sceneValueReport: number[];
        electricalMessageNotification: number[];
        energyRecordStatus: number[];
        outputEnergyConsumptionOfDay: number;
        outputEnergyConsumptionOfMonth: number;
    };
    commands: {
        protocolData: {data: number[]};
        sceneReportListSet: {data: number[]};
        wakeupDevice: {data: number[]};
        readElectricityRecords: {data: number[]};
        buttonTypeEvent: {data: number[]};
    };
    commandResponses: {
        readRecordResp: {data: number[]};
    };
}

const snzb02dr2ClusterName = "customSonoffSnzb02dr2";
const snzb02dr2RemoteSourceTemperatureRange = {min: -20, max: 60};
const snzb02dr2RemoteSourceHumidityRange = {min: 0, max: 99.9};
const snzb02dr2SensorStateLookup = {unbound: 0x00, online: 0x01, offline: 0x02, restored: 0x03} as const;
const snzb02dr2StatusLookup = {unbound: 0x00, using: 0x01, offline: 0x02} as const;
const snzb02dr2SourceTemperatureKeys: string[] = ["source_1_temperature", "source_2_temperature"];
const snzb02dr2SourceHumidityKeys: string[] = ["source_1_humidity", "source_2_humidity"];
const snzb02dr2SourceTemperatureStateKeys: string[] = ["source_1_temperature_state", "source_2_temperature_state"];
const snzb02dr2SourceHumidityStateKeys: string[] = ["source_1_humidity_state", "source_2_humidity_state"];
const snzb02dr2SourceStateKeys: string[] = [...snzb02dr2SourceTemperatureStateKeys, ...snzb02dr2SourceHumidityStateKeys];

interface SonoffSnzb02dr2RemoteSourceItem {
    type: 0x00 | 0x01;
    id: 0x00 | 0x01;
    state: 0x00 | 0x01 | 0x02 | 0x03;
    value?: number[];
}

const snzb02dr2RemoteSourceItemDefinitions = [
    {type: 0x00, id: 0x00, valueKey: "source_1_temperature", stateKey: "source_1_temperature_state"},
    {type: 0x00, id: 0x01, valueKey: "source_2_temperature", stateKey: "source_2_temperature_state"},
    {type: 0x01, id: 0x00, valueKey: "source_1_humidity", stateKey: "source_1_humidity_state"},
    {type: 0x01, id: 0x01, valueKey: "source_2_humidity", stateKey: "source_2_humidity_state"},
] as const;

const snzb02dr2ReadInt16LE = (data: ArrayLike<number>, index: number): number => {
    const unsigned = (data[index] ?? 0) | ((data[index + 1] ?? 0) << 8);
    return unsigned >= 0x8000 ? unsigned - 0x10000 : unsigned;
};

/** Build the UINT8 elements contained by the 0x601E ZCL ARRAY value. */
const buildSonoffSnzb02dr2RemoteSourceElements = (items: SonoffSnzb02dr2RemoteSourceItem[]): number[] => {
    if (items.length === 0 || items.length > 4) {
        throw new Error(`Invalid remote source SensorCount: ${items.length}`);
    }

    const seen = new Set<string>();
    for (const item of items) {
        const key = `${item.type}:${item.id}`;
        if (seen.has(key)) {
            throw new Error(`Duplicate remote source item (type=${item.type}, id=${item.id})`);
        }
        seen.add(key);

        if (item.value !== undefined && item.value.length !== 2) {
            throw new Error("Remote source item value must be 2 bytes when present");
        }
    }

    const tlvLength = 1 + items.reduce((sum, item) => sum + 4 + (item.value?.length ?? 0), 0);
    const elements = [0x01, 0x01, 0x00, 0x03, tlvLength, items.length];
    for (const item of items) {
        elements.push(item.type, item.id, item.state, item.value?.length ?? 0, ...(item.value ?? []));
    }
    return elements;
};

const parseSonoffSnzb02dr2RemoteSourceElements = (elements: number[] | undefined): SonoffSnzb02dr2RemoteSourceItem[] | undefined => {
    if (
        elements === undefined ||
        elements.length < 6 ||
        elements[0] !== 0x01 ||
        elements[1] !== 0x01 ||
        elements[2] !== 0x00 ||
        elements[3] !== 0x03 ||
        elements[4] + 5 !== elements.length
    ) {
        return;
    }

    const sensorCount = elements[5];
    if (sensorCount > 4) return;

    const items: SonoffSnzb02dr2RemoteSourceItem[] = [];
    const seen = new Set<string>();
    let offset = 6;
    for (let index = 0; index < sensorCount; index++) {
        if (offset + 4 > elements.length) return;

        const type = elements[offset];
        const id = elements[offset + 1];
        const state = elements[offset + 2];
        const valueLength = elements[offset + 3];
        if ((type !== 0x00 && type !== 0x01) || (id !== 0x00 && id !== 0x01) || ![0x00, 0x01, 0x02, 0x03].includes(state)) return;
        if ((valueLength !== 0 && valueLength !== 2) || offset + 4 + valueLength > elements.length) return;
        const key = `${type}:${id}`;
        if (seen.has(key)) return;
        seen.add(key);

        offset += 4;
        const value = valueLength === 2 ? elements.slice(offset, offset + valueLength) : undefined;
        if (type === 0x01 && value !== undefined && ((value[0] ?? 0) | ((value[1] ?? 0) << 8)) > 10000) return;
        offset += valueLength;
        items.push({type, id, state, value} as SonoffSnzb02dr2RemoteSourceItem);
    }

    return offset === elements.length ? items : undefined;
};

const sonoffExtend = {
    valveControl: (): ModernExtend => {
        const clusterName = "customSonoffTrvzbt";
        const enableKey = "direct_control_enable";
        const targetKey = "valve_direct_control_target";
        const durationKey = "duration_time";
        const defaultTarget = 50;
        const defaultDuration = 0;
        const controlType = 0x00;
        const controlLength = 0x06;
        const exposes = [
            e
                .binary(enableKey, ea.ALL, true, false)
                .withLabel("Valve direct control")
                .withCategory("config")
                .withDescription("Enable or disable direct valve control. The default opening is 50% and duration is permanent."),
            e
                .numeric(durationKey, ea.ALL)
                .withLabel("Valve direct control duration")
                .withCategory("config")
                .withValueMin(0)
                .withValueMax(1439)
                .withValueStep(1)
                .withUnit("min")
                .withDescription(
                    "Direct control duration in minutes: 0 means permanent (default), or set 1 to 1440. Changes are saved while off and sent immediately while on.",
                ),
            e
                .numeric(targetKey, ea.ALL)
                .withLabel("Valve direct control opening")
                .withCategory("config")
                .withValueMin(0)
                .withValueMax(100)
                .withValueStep(1)
                .withUnit("%")
                .withDescription(
                    "Target valve opening. Changes are saved while direct control is off and sent immediately while it is on. Default: 50%.",
                ),
        ];
        const fromZigbee: Fz.Converter<typeof clusterName, SonoffTrvzbt, ["attributeReport", "readResponse"]>[] = [
            {
                cluster: clusterName,
                type: ["attributeReport", "readResponse"],
                convert: (model, msg) => {
                    const bytes = zclArrayValueToBytes(msg.data.valveDirectControl);
                    if (bytes?.length !== 2 + controlLength || bytes[0] !== controlType || bytes[1] !== controlLength) {
                        return;
                    }

                    const enabled = bytes[2];
                    if (enabled === 0x00) {
                        return {[enableKey]: false};
                    }

                    const targetPercent = bytes[3];
                    const durationSeconds = Buffer.from(bytes).readUInt32LE(4);
                    const validDuration = durationSeconds === 0 || (durationSeconds >= 60 && durationSeconds <= 86400);
                    if (enabled !== 0x01 || targetPercent > 100 || !validDuration) {
                        return;
                    }

                    return {[enableKey]: true, [targetKey]: targetPercent, [durationKey]: durationSeconds / 60};
                },
            },
        ];
        const toZigbee: Tz.Converter[] = [
            {
                key: [enableKey, targetKey, durationKey],
                convertGet: async (entity) => {
                    await entity.read<typeof clusterName, SonoffTrvzbt>(clusterName, ["valveDirectControl"]);
                },
                convertSet: async (entity, key, value, meta) => {
                    const currentState = meta.state ?? {};
                    const enabled = key === enableKey ? value : currentState[enableKey];
                    const targetPercent = (key === targetKey ? value : (currentState[targetKey] ?? defaultTarget)) as number;
                    const durationMinutes = (key === durationKey ? value : (currentState[durationKey] ?? defaultDuration)) as number;
                    const changingSettingsWhileDisabled = key !== enableKey && enabled !== true;
                    if (changingSettingsWhileDisabled) {
                        return {state: {[key]: value}};
                    }

                    const payload = Buffer.alloc(2 + controlLength);
                    payload[0] = controlType;
                    payload[1] = controlLength;
                    const state: KeyValueAny = {[enableKey]: enabled};
                    if (enabled === true) {
                        const durationSeconds = durationMinutes * 60;
                        payload[2] = 0x01; //enable
                        payload[3] = targetPercent;
                        payload.writeUInt32LE(durationSeconds, 4);
                        state[targetKey] = targetPercent;
                        state[durationKey] = durationSeconds / 60;
                    }

                    await entity.write(clusterName, {
                        [0x6041]: {
                            type: Zcl.DataType.ARRAY,
                            value: {elementType: Zcl.DataType.UINT8, elements: payload},
                        },
                    });
                    return {state};
                },
            },
        ];
        return {exposes, fromZigbee, toZigbee, isModernExtend: true};
    },
    holidaySchedule: ({
        clusterName,
        canSelectHeatingBehavior,
    }: {
        clusterName: "customSonoffTpWgzba" | "customSonoffTrvzbt";
        canSelectHeatingBehavior: boolean;
    }): ModernExtend => {
        const property = "holiday_schedule";
        const startKey = "holiday_start_time";
        const endKey = "holiday_end_time";
        const modeKey = "holiday_mode";
        const temperatureKey = "holiday_target_temperature";
        const scheduleKeys = [startKey, endKey];
        const dateTimeFormat = "YYYY-MM-DDTHH:mm";
        const targetTemperatureMode = "target_temperature";
        const offMode = "off";
        const holidayModes = [targetTemperatureMode, offMode];
        const invalidTargetTemperature = 0xffff;
        const {min, max, step} = sonoffTrvzbtTargetTemperatureRange;

        // Use UTC formatting to preserve the device's local clock fields.
        const formatScheduleTime = (localSecondsSince2000: number): string => {
            const calendarTimeMs = (YEAR_2000_IN_UTC + localSecondsSince2000) * 1000;
            return new Date(calendarTimeMs).toISOString().slice(0, dateTimeFormat.length);
        };
        const parseScheduleTime = (value: unknown): number | undefined => {
            if (!utils.isString(value)) {
                return;
            }

            const calendarSeconds = parseIsoWithOffsetToUtcSeconds(`${value}Z`);
            if (calendarSeconds === undefined) {
                return;
            }

            const deviceSeconds = calendarSeconds - YEAR_2000_IN_UTC;
            const fitsUint32 = deviceSeconds >= 0 && deviceSeconds <= 0xffffffff;
            if (!fitsUint32 || formatScheduleTime(deviceSeconds) !== value) {
                return;
            }
            return deviceSeconds;
        };

        const exposes: Expose[] = [
            e
                .text(startKey, ea.ALL)
                .withLabel("Holiday begin time")
                .withCategory("config")
                .withDescription(`Enter the local date and time when Holiday mode starts (${dateTimeFormat}).`),
            e
                .text(endKey, ea.ALL)
                .withLabel("Holiday end time")
                .withCategory("config")
                .withDescription(
                    `Enter the local date and time when Holiday mode ends (${dateTimeFormat}). The end time must be after the start time.`,
                ),
        ];
        if (canSelectHeatingBehavior) {
            holidayModes.push("open");
            scheduleKeys.push(modeKey);
            exposes.push(
                e
                    .enum(modeKey, ea.ALL, holidayModes)
                    .withLabel("Holiday mode heating behavior")
                    .withCategory("config")
                    .withDescription("Heating behavior during the holiday."),
            );
        }
        scheduleKeys.push(temperatureKey);
        exposes.push(
            e
                .numeric(temperatureKey, ea.ALL)
                .withLabel("Holiday mode target temperature")
                .withCategory("config")
                .withUnit("°C")
                .withValueMin(min)
                .withValueMax(max)
                .withValueStep(step)
                .withDescription("Set the temperature to maintain during the holiday"),
        );

        const scheduleState = (startTime: string, endTime: string, holidayMode: string, targetTemperature: number | undefined): KeyValueAny => {
            const schedule: KeyValueAny = {start_time: startTime, end_time: endTime};
            const state: KeyValueAny = {[property]: schedule, [startKey]: startTime, [endKey]: endTime};
            if (canSelectHeatingBehavior) {
                schedule.holiday_mode = holidayMode;
                state[modeKey] = holidayMode;
            }
            if (targetTemperature !== undefined) {
                if (!canSelectHeatingBehavior || holidayMode === targetTemperatureMode) {
                    schedule.target_temp = targetTemperature;
                }
                state[temperatureKey] = targetTemperature;
            }
            return state;
        };

        const fromZigbee: Fz.Converter<typeof clusterName, SonoffTrvzbt, ["attributeReport", "readResponse"]>[] = [
            {
                cluster: clusterName,
                type: ["attributeReport", "readResponse"],
                convert: (model, msg) => {
                    const schedule = msg.data.holidaySchedule;
                    if (schedule === undefined) {
                        return;
                    }

                    const start = getSonoffStructNumber(schedule, 0, Zcl.DataType.UINT32);
                    const end = getSonoffStructNumber(schedule, 1, Zcl.DataType.UINT32);
                    if (start === 0 && end === 0) {
                        return {[property]: null, [startKey]: "", [endKey]: ""};
                    }

                    const mode = getSonoffStructNumber(schedule, 2, Zcl.DataType.UINT8);
                    const temperature = getSonoffStructNumber(schedule, 3, Zcl.DataType.UINT16);
                    const holidayMode = holidayModes[mode];
                    if (start === undefined || end === undefined || temperature === undefined || holidayMode === undefined) {
                        return;
                    }

                    const targetTemperature = temperature === invalidTargetTemperature ? undefined : temperature / 100;
                    return scheduleState(formatScheduleTime(start), formatScheduleTime(end), holidayMode, targetTemperature);
                },
            },
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: scheduleKeys,
                convertSet: async (entity, key, value, meta) => {
                    const update = {[key]: value};
                    const settings = {...meta.state, ...update};
                    const startTime = settings[startKey] as string | undefined;
                    const endTime = settings[endKey] as string | undefined;
                    const holidayMode = canSelectHeatingBehavior ? (settings[modeKey] as string | undefined) : targetTemperatureMode;
                    const targetTemperature = settings[temperatureKey] as number | undefined;
                    const start = parseScheduleTime(startTime);
                    const end = parseScheduleTime(endTime);
                    const invalidTimeEdit = (key === startKey && start === undefined) || (key === endKey && end === undefined);
                    if (invalidTimeEdit) {
                        logger.error(`Invalid ${key}: expected local date and time (${dateTimeFormat})`, NS);
                        return;
                    }

                    const usesTargetTemperature = holidayMode === targetTemperatureMode;
                    const scheduleIsIncomplete = start === undefined || end === undefined || holidayMode === undefined;
                    const needsTemperatureDraft = usesTargetTemperature ? targetTemperature === undefined : key === temperatureKey;
                    if (scheduleIsIncomplete || needsTemperatureDraft) {
                        return {state: update};
                    }
                    if (end <= start) {
                        logger.error(`Invalid ${key}: holiday end time must be after the start`, NS);
                        return;
                    }

                    const encodedTemperature = usesTargetTemperature ? Math.round(targetTemperature * 100) : invalidTargetTemperature;
                    const holidaySchedule: SonoffStructValue = [
                        {elmType: Zcl.DataType.UINT32, elmVal: start},
                        {elmType: Zcl.DataType.UINT32, elmVal: end},
                        {elmType: Zcl.DataType.UINT8, elmVal: holidayModes.indexOf(holidayMode)},
                        {elmType: Zcl.DataType.UINT16, elmVal: encodedTemperature},
                    ];
                    await entity.write<typeof clusterName, SonoffTrvzbt>(clusterName, {holidaySchedule});

                    const savedTargetTemperature = usesTargetTemperature ? encodedTemperature / 100 : targetTemperature;
                    return {state: scheduleState(startTime, endTime, holidayMode, savedTargetTemperature)};
                },
                convertGet: async (entity) => {
                    await entity.read<typeof clusterName, SonoffTrvzbt>(clusterName, ["holidaySchedule"]);
                },
            },
        ];

        return {exposes, fromZigbee, toZigbee, isModernExtend: true};
    },
    externalSwitchActions: (args: {endpointNames?: string[]; gate: FirmwareFeatureGate; withSwitchOnOff?: boolean}): ModernExtend => {
        const clusterName = "customClusterEwelink" as const;
        const {endpointNames = undefined, gate, withSwitchOnOff = true} = args;
        const actionLookup: Record<number, string> = {
            2: "double_click",
            3: "long_press",
            ...(withSwitchOnOff ? {4: "switch_on", 5: "switch_off"} : {}),
        };
        const getActions = (device: Zh.Device | DummyDevice): string[] => {
            const actions = ["toggle"];
            if (utils.isDummyDevice(device) || gate(device)) {
                actions.push(...Object.values(actionLookup));
            }
            return endpointNames ? actions.flatMap((action) => endpointNames.map((endpointName) => `${action}_${endpointName}`)) : actions;
        };
        const externalSwitchConverter = {
            cluster: clusterName,
            type: ["attributeReport"],
            convert: (model, msg, publish, options, meta) => {
                if (!gate(msg.device)) {
                    return;
                }
                const value = msg.data.detachRelayActionEvent;
                const action = actionLookup[value];
                if (action === undefined) {
                    return;
                }
                return {action: utils.postfixWithEndpointName(action, msg, model, meta)};
            },
        } satisfies Fz.Converter<typeof clusterName, SonoffEwelink, ["attributeReport"]>;
        return {
            exposes: [(device) => [e.enum("action", ea.STATE, getActions(device)).withDescription("Triggered action (e.g. a button click)")]],
            fromZigbee: [fz.command_toggle, externalSwitchConverter],
            isModernExtend: true,
        };
    },
    snzb02dr2RemoteSource: (): ModernExtend => {
        const clusterName = snzb02dr2ClusterName;
        const remoteSourceExposes = [
            e
                .enum("remote_source_status", ea.ALL, Object.keys(snzb02dr2StatusLookup))
                .withCategory("config")
                .withDescription("Overall remote source status. Setting unbound clears all items, offline marks every bound item offline."),
            e
                .numeric("source_1_temperature", ea.ALL)
                .withValueMin(snzb02dr2RemoteSourceTemperatureRange.min)
                .withValueMax(snzb02dr2RemoteSourceTemperatureRange.max)
                .withValueStep(0.1)
                .withUnit("°C")
                .withDescription(
                    "Displays the bound remote sensor's temperature on the device screen, updating automatically every 30 minutes or manually by briefly pressing the button on the back of the SNZB-02DR2.",
                ),
            e
                .enum("source_1_temperature_state", ea.ALL, Object.keys(snzb02dr2SensorStateLookup))
                .withDescription(
                    "State of the source 1 temperature item. State-only online/restored updates do not overwrite the stored measurement.",
                ),
            e
                .numeric("source_1_humidity", ea.ALL)
                .withValueMin(snzb02dr2RemoteSourceHumidityRange.min)
                .withValueMax(snzb02dr2RemoteSourceHumidityRange.max)
                .withValueStep(0.1)
                .withUnit("%")
                .withDescription(
                    "Displays the bound remote sensor's humidity on the device screen, updating automatically every 30 minutes or manually by briefly pressing the button on the back of the SNZB-02DR2.",
                ),
            e
                .enum("source_1_humidity_state", ea.ALL, Object.keys(snzb02dr2SensorStateLookup))
                .withDescription("State of the source 1 humidity item. State-only online/restored updates do not overwrite the stored measurement."),
            e
                .numeric("source_2_temperature", ea.ALL)
                .withValueMin(snzb02dr2RemoteSourceTemperatureRange.min)
                .withValueMax(snzb02dr2RemoteSourceTemperatureRange.max)
                .withValueStep(0.1)
                .withUnit("°C")
                .withDescription(
                    "Displays the bound remote sensor's temperature on the device screen, updating automatically every 30 minutes or manually by briefly pressing the button on the back of the SNZB-02DR2.",
                ),
            e
                .enum("source_2_temperature_state", ea.ALL, Object.keys(snzb02dr2SensorStateLookup))
                .withDescription(
                    "State of the source 2 temperature item. State-only online/restored updates do not overwrite the stored measurement.",
                ),
            e
                .numeric("source_2_humidity", ea.ALL)
                .withValueMin(snzb02dr2RemoteSourceHumidityRange.min)
                .withValueMax(snzb02dr2RemoteSourceHumidityRange.max)
                .withValueStep(0.1)
                .withUnit("%")
                .withDescription(
                    "Displays the bound remote sensor's humidity on the device screen, updating automatically every 30 minutes or manually by briefly pressing the button on the back of the SNZB-02DR2.",
                ),
            e
                .enum("source_2_humidity_state", ea.ALL, Object.keys(snzb02dr2SensorStateLookup))
                .withDescription("State of the source 2 humidity item. State-only online/restored updates do not overwrite the stored measurement."),
        ];

        const encodeRemoteSourceValue = (type: 0x00 | 0x01, value: number, key: string): number[] => {
            utils.assertNumber(value, key);
            const raw = Math.round(value * 100);
            if (type === 0x00 && (raw < snzb02dr2RemoteSourceTemperatureRange.min * 100 || raw > snzb02dr2RemoteSourceTemperatureRange.max * 100)) {
                throw new Error(
                    `Invalid ${key}: temperature must be between ${snzb02dr2RemoteSourceTemperatureRange.min} and ${snzb02dr2RemoteSourceTemperatureRange.max}`,
                );
            }
            if (type === 0x01 && (raw < snzb02dr2RemoteSourceHumidityRange.min * 100 || raw > snzb02dr2RemoteSourceHumidityRange.max * 100)) {
                throw new Error(
                    `Invalid ${key}: humidity must be between ${snzb02dr2RemoteSourceHumidityRange.min} and ${snzb02dr2RemoteSourceHumidityRange.max}`,
                );
            }
            return [raw & 0xff, (raw >> 8) & 0xff];
        };

        const readRemoteSource = async (entity: Zh.Endpoint | Zh.Group): Promise<void> => {
            await entity.read<typeof clusterName, SonoffSnzb02dr2>(clusterName, [0x600e, 0x601e]);
        };

        const writeRemoteSourceStatus = async (entity: Zh.Endpoint | Zh.Group, status: 0x00 | 0x01 | 0x02): Promise<void> => {
            await entity.write<typeof clusterName, SonoffSnzb02dr2>(clusterName, {[0x600e]: {value: status, type: Zcl.DataType.UINT8}}, undefined);
        };

        const writeRemoteSourceItems = async (entity: Zh.Endpoint | Zh.Group, items: SonoffSnzb02dr2RemoteSourceItem[]): Promise<void> => {
            await entity.write<typeof clusterName, SonoffSnzb02dr2>(
                clusterName,
                {
                    [0x601e]: {
                        value: {
                            elementType: Zcl.DataType.UINT8,
                            elements: buildSonoffSnzb02dr2RemoteSourceElements(items),
                        },
                        type: Zcl.DataType.ARRAY,
                    },
                },
                undefined,
            );
        };

        const buildCachedRemoteSourceSnapshot = (meta: Tz.Meta, overrides: SonoffSnzb02dr2RemoteSourceItem[]): SonoffSnzb02dr2RemoteSourceItem[] => {
            const overrideKeys = new Set(overrides.map((item) => `${item.type}:${item.id}`));
            const snapshot = [...overrides];
            for (const definition of snzb02dr2RemoteSourceItemDefinitions) {
                if (overrideKeys.has(`${definition.type}:${definition.id}`)) continue;

                const cachedValue = meta.state?.[definition.valueKey];
                const cachedState = meta.state?.[definition.stateKey];
                const state =
                    typeof cachedState === "string"
                        ? snzb02dr2SensorStateLookup[cachedState as keyof typeof snzb02dr2SensorStateLookup]
                        : typeof cachedValue === "number"
                          ? snzb02dr2SensorStateLookup.online
                          : undefined;
                if (state === undefined || state === snzb02dr2SensorStateLookup.unbound) continue;

                const value =
                    typeof cachedValue === "number" && (state === snzb02dr2SensorStateLookup.online || state === snzb02dr2SensorStateLookup.restored)
                        ? encodeRemoteSourceValue(definition.type, cachedValue, definition.valueKey)
                        : undefined;
                snapshot.push({type: definition.type, id: definition.id, state, value});
            }
            return snapshot;
        };

        const writeRemoteSource = async (
            entity: Zh.Endpoint | Zh.Group,
            meta: Tz.Meta,
            items: SonoffSnzb02dr2RemoteSourceItem[],
        ): Promise<boolean> => {
            const cachedStatus = meta.state?.remote_source_status;
            let gateWasEnabled = cachedStatus !== "using" && cachedStatus !== "offline";
            let itemsToWrite = items;
            if (gateWasEnabled) {
                itemsToWrite = buildCachedRemoteSourceSnapshot(meta, items);
                await writeRemoteSourceStatus(entity, snzb02dr2StatusLookup.using);
            }

            try {
                await writeRemoteSourceItems(entity, itemsToWrite);
            } catch (error) {
                // Z2M can restore a stale cached 'using' status while the device has already
                // returned to UNBOUND. Re-enable the gate and restore a complete cached snapshot.
                if (!gateWasEnabled && error instanceof Error && error.message.includes("INVALID_VALUE")) {
                    await writeRemoteSourceStatus(entity, snzb02dr2StatusLookup.using);
                    gateWasEnabled = true;
                    itemsToWrite = buildCachedRemoteSourceSnapshot(meta, items);
                    await writeRemoteSourceItems(entity, itemsToWrite);
                    return gateWasEnabled;
                }
                if (error instanceof Error && error.message.includes("UNSUPPORTED_ATTRIBUTE")) {
                    throw new Error(
                        "The device rejected remote source attribute 0x601E: firmware 1.0.5 or later is required. Update the device via OTA and retry.",
                    );
                }
                throw error;
            }

            return gateWasEnabled;
        };

        const fromZigbee: Fz.Converter<typeof clusterName, SonoffSnzb02dr2, ["attributeReport", "readResponse"]>[] = [
            {
                cluster: clusterName,
                type: ["attributeReport", "readResponse"],
                convert: (model, msg, publish, options, meta) => {
                    const result: KeyValue = {};
                    const statusRaw = msg.data.temperatureSensorSelect;
                    if (statusRaw !== undefined && Object.values(snzb02dr2StatusLookup).includes(statusRaw as 0 | 1 | 2)) {
                        result.remote_source_status = utils.getFromLookupByValue(statusRaw, snzb02dr2StatusLookup);
                    }

                    if (msg.data.remoteSourceItems !== undefined) {
                        const items = parseSonoffSnzb02dr2RemoteSourceElements(msg.data.remoteSourceItems);
                        if (items?.length === 0) {
                            // A read after writing 0x600E=USING can contain the new aggregate status and an
                            // empty 0x601E snapshot in the same response. In that case 0x600E is authoritative;
                            // the empty snapshot only means that no source items have been written yet.
                            if (result.remote_source_status === undefined) {
                                result.remote_source_status = "unbound";
                            }
                            for (const definition of snzb02dr2RemoteSourceItemDefinitions) {
                                result[definition.stateKey] = "unbound";
                                result[definition.valueKey] = null;
                            }
                        } else if (items !== undefined) {
                            for (const item of items) {
                                const sourcePrefix = `source_${item.id + 1}`;
                                const measurement = item.type === 0x00 ? "temperature" : "humidity";
                                const valueKey = `${sourcePrefix}_${measurement}`;
                                result[`${valueKey}_state`] = utils.getFromLookupByValue(item.state, snzb02dr2SensorStateLookup);
                                if (
                                    result.remote_source_status === undefined &&
                                    (item.state === snzb02dr2SensorStateLookup.online || item.state === snzb02dr2SensorStateLookup.restored)
                                ) {
                                    result.remote_source_status = "using";
                                }

                                if (item.state === snzb02dr2SensorStateLookup.unbound) {
                                    result[valueKey] = null;
                                } else if (item.value !== undefined) {
                                    const raw =
                                        item.type === 0x00 ? snzb02dr2ReadInt16LE(item.value, 0) : (item.value[0] ?? 0) | ((item.value[1] ?? 0) << 8);
                                    result[valueKey] = utils.precisionRound(raw / 100, 2);
                                }
                            }
                        }
                    }

                    return Object.keys(result).length > 0 ? result : undefined;
                },
            },
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: [...snzb02dr2SourceTemperatureKeys, ...snzb02dr2SourceHumidityKeys, ...snzb02dr2SourceStateKeys, "remote_source_status"],
                convertSet: async (entity, key, value, meta) => {
                    const returnState: KeyValue = {};

                    if (key === "remote_source_status") {
                        utils.assertString(value, key);
                        const status = snzb02dr2StatusLookup[value as keyof typeof snzb02dr2StatusLookup];
                        if (status === undefined) {
                            throw new Error(`Invalid ${key}: expected one of ${Object.keys(snzb02dr2StatusLookup).join(", ")}`);
                        }

                        if (status === snzb02dr2StatusLookup.using) {
                            const snapshot = buildCachedRemoteSourceSnapshot(meta, []);
                            await writeRemoteSourceStatus(entity, status);
                            if (snapshot.length > 0) {
                                await writeRemoteSourceItems(entity, snapshot);
                            }
                            returnState.remote_source_status = "using";
                        } else {
                            await writeRemoteSourceStatus(entity, status);
                            returnState.remote_source_status = value;
                            if (status === snzb02dr2StatusLookup.unbound) {
                                for (const definition of snzb02dr2RemoteSourceItemDefinitions) {
                                    returnState[definition.stateKey] = "unbound";
                                    returnState[definition.valueKey] = null;
                                }
                            }
                        }
                        await readRemoteSource(entity);
                        return {state: returnState};
                    }

                    const source = key.includes("source_1") ? 1 : 2;
                    const id = (source - 1) as 0x00 | 0x01;
                    const type = key.includes("temperature") ? 0x00 : 0x01;
                    const valueKey = `source_${source}_${type === 0x00 ? "temperature" : "humidity"}`;
                    const stateKey = `${valueKey}_state`;
                    const items: SonoffSnzb02dr2RemoteSourceItem[] = [];

                    if (snzb02dr2SourceTemperatureKeys.includes(key) || snzb02dr2SourceHumidityKeys.includes(key)) {
                        utils.assertNumber(value, key);
                        items.push({type, id, state: snzb02dr2SensorStateLookup.online, value: encodeRemoteSourceValue(type, value, key)});
                        returnState[key] = value;
                        returnState[stateKey] = "online";
                    } else if (snzb02dr2SourceStateKeys.includes(key)) {
                        utils.assertString(value, key);
                        const state = snzb02dr2SensorStateLookup[value as keyof typeof snzb02dr2SensorStateLookup];
                        if (state === undefined) {
                            throw new Error(`Invalid ${key}: expected one of ${Object.keys(snzb02dr2SensorStateLookup).join(", ")}`);
                        }

                        items.push({type, id, state});
                        if (state === snzb02dr2SensorStateLookup.unbound) {
                            returnState[valueKey] = null;
                        }
                        returnState[key] = value;
                    } else {
                        throw new Error(`Unsupported SNZB-02DR2 remote source key: ${key}`);
                    }

                    await writeRemoteSource(entity, meta, items);
                    await readRemoteSource(entity);
                    if (items[0].state === snzb02dr2SensorStateLookup.online || items[0].state === snzb02dr2SensorStateLookup.restored) {
                        returnState.remote_source_status = "using";
                    }
                    return {state: returnState};
                },
                convertGet: async (entity, key, meta) => {
                    await readRemoteSource(entity);
                },
            },
        ];

        return {
            exposes: remoteSourceExposes,
            fromZigbee,
            toZigbee,
            isModernExtend: true,
        };
    },
    addCustomClusterEwelink: () => {
        return m.deviceAddCustomCluster("customClusterEwelink", {
            name: "customClusterEwelink",
            ID: 0xfc11,
            attributes: {
                childLock: {name: "childLock", ID: 0x0000, type: Zcl.DataType.BOOLEAN, write: true},
                networkLed: {name: "networkLed", ID: 0x0001, type: Zcl.DataType.BOOLEAN, write: true},
                backLight: {name: "backLight", ID: 0x0002, type: Zcl.DataType.BOOLEAN, write: true},
                faultCode: {name: "faultCode", ID: 0x0010, type: Zcl.DataType.INT32, write: true, min: -2147483648},
                radioPower: {name: "radioPower", ID: 0x0012, type: Zcl.DataType.INT16, write: true, min: -32768},
                radioPowerWithManuCode: {
                    name: "radioPowerWithManuCode",
                    ID: 0x0012,
                    type: Zcl.DataType.INT16,
                    manufacturerCode: Zcl.ManufacturerCode.SHENZHEN_COOLKIT_TECHNOLOGY_CO_LTD,

                    write: true,
                    min: -32768,
                },
                delayedPowerOnState: {name: "delayedPowerOnState", ID: 0x0014, type: Zcl.DataType.BOOLEAN, write: true},
                delayedPowerOnTime: {name: "delayedPowerOnTime", ID: 0x0015, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                externalTriggerMode: {name: "externalTriggerMode", ID: 0x0016, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                detachRelayMode: {name: "detachRelayMode", ID: 0x0017, type: Zcl.DataType.BOOLEAN, write: true},
                deviceWorkMode: {name: "deviceWorkMode", ID: 0x0018, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                detachRelayMode2: {name: "detachRelayMode2", ID: 0x0019, type: Zcl.DataType.BITMAP8, write: true},
                motorTravelCalibrationAction: {name: "motorTravelCalibrationAction", ID: 0x5001, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                upperLimitCompensation: {name: "upperLimitCompensation", ID: 0x5002, type: Zcl.DataType.CHAR_STR, write: true},
                lackWaterCloseValveTimeout: {name: "lackWaterCloseValveTimeout", ID: 0x5011, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                motorTravelCalibrationStatus: {name: "motorTravelCalibrationStatus", ID: 0x5012, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                motorRunStatus: {name: "motorRunStatus", ID: 0x5013, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                singleSwitchMode: {name: "singleSwitchMode", ID: 0x6038, type: Zcl.DataType.BOOLEAN, write: true},
                acCurrentCurrentValue: {name: "acCurrentCurrentValue", ID: 0x7004, type: Zcl.DataType.UINT32, write: true, max: 0xffffffff},
                acCurrentVoltageValue: {name: "acCurrentVoltageValue", ID: 0x7005, type: Zcl.DataType.UINT32, write: true, max: 0xffffffff},
                acCurrentPowerValue: {name: "acCurrentPowerValue", ID: 0x7006, type: Zcl.DataType.UINT32, write: true, max: 0xffffffff},
                outlet_control_protect: {name: "outlet_control_protect", ID: 0x7007, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                energyToday: {name: "energyToday", ID: 0x7009, type: Zcl.DataType.UINT32, write: true, max: 0xffffffff},
                energyMonth: {name: "energyMonth", ID: 0x700a, type: Zcl.DataType.UINT32, write: true, max: 0xffffffff},
                energyYesterday: {name: "energyYesterday", ID: 0x700b, type: Zcl.DataType.UINT32, write: true, max: 0xffffffff},
                setCalibrationAction: {name: "setCalibrationAction", ID: 0x001d, type: Zcl.DataType.CHAR_STR, write: true},
                calibrationStatus: {name: "calibrationStatus", ID: 0x001e, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                calibrationProgress: {name: "calibrationProgress", ID: 0x0020, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                minBrightnessThreshold: {name: "minBrightnessThreshold", ID: 0x4001, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                maxBrightnessThreshold: {name: "maxBrightnessThreshold", ID: 0x4002, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                dimmingLightRate: {name: "dimmingLightRate", ID: 0x4003, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                transitionTime: {name: "transitionTime", ID: 0x001f, type: Zcl.DataType.UINT32, write: true, max: 0xffffffff},
                levelForCalibration: {name: "levelForCalibration", ID: 0x4006, type: Zcl.DataType.UINT8},
                programmableStepperSequence: {name: "programmableStepperSequence", ID: 0x0022, type: Zcl.DataType.ARRAY, write: true},
                detachRelayActionEvent: {name: "detachRelayActionEvent", ID: 0x0028, type: Zcl.DataType.UINT8},
                pulseFastClickEnableBitmap: {name: "pulseFastClickEnableBitmap", ID: 0x002b, type: Zcl.DataType.BITMAP8, write: true},
            },
            commands: {
                protocolData: {name: "protocolData", ID: 0x01, parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}]},
            },
            commandsResponse: {},
        });
    },
    occupancyZoneEnable(deviceZoneCount: number, zoneStep: number, mergeFirstTwoZone = false): ModernExtend {
        const exposedZoneCount = mergeFirstTwoZone ? deviceZoneCount - 1 : deviceZoneCount;

        // Generate interval distance description
        const getZoneRange = (zoneIndex: number): string => {
            if (mergeFirstTwoZone) {
                if (zoneIndex === 0) {
                    return `0m-${zoneStep * 2}m`;
                }
                const start = zoneStep * 2 + (zoneIndex - 1) * zoneStep;
                const end = start + zoneStep;
                return `${start}m-${end}m`;
            }
            const start = zoneIndex * zoneStep;
            const end = start + zoneStep;
            return `${start}m-${end}m`;
        };

        const exposes = Array.from({length: exposedZoneCount}, (_, i) =>
            e
                .binary(`enable_occupancy_zone_${i + 1}`, ea.ALL, true, false)
                .withLabel(`Zone ${i + 1} (${getZoneRange(i)})`)
                .withCategory("config"),
        );

        const toZigbee: Tz.Converter[] = [
            {
                key: Array.from({length: exposedZoneCount}, (_, i) => `enable_occupancy_zone_${i + 1}`),
                convertSet: async (entity, key, value, meta) => {
                    const zone = Number.parseInt(key.split("_").at(-1) ?? "0", 10);

                    // Rebuild bitmap from current states
                    let bitmap = 0;
                    for (let z = 1; z <= exposedZoneCount; z++) {
                        if (meta.state[`enable_occupancy_zone_${z}`]) {
                            if (mergeFirstTwoZone && z === 1) {
                                bitmap |= 0b11; // bit0 + bit1
                            } else {
                                const bitIndex = mergeFirstTwoZone ? z : z - 1;
                                bitmap |= 1 << bitIndex;
                            }
                        }
                    }

                    // Apply current change to bitmap
                    if (mergeFirstTwoZone && zone === 1) {
                        if (value) {
                            bitmap |= 0b11;
                        } else {
                            bitmap &= ~0b11;
                        }
                    } else {
                        const bitIndex = mergeFirstTwoZone ? zone : zone - 1;
                        if (value) {
                            bitmap |= 1 << bitIndex;
                        } else {
                            bitmap &= ~(1 << bitIndex);
                        }
                    }

                    await entity.write(
                        "customClusterEwelink",
                        {
                            [0x2016]: {
                                value: bitmap,
                                type: Zcl.DataType.BITMAP16,
                            },
                        },
                        utils.getOptions(meta.mapped, entity),
                    );

                    return {
                        state: {
                            [key]: value,
                        },
                    };
                },
            },
        ];

        const fromZigbee: Fz.Converter<"customClusterEwelink", SonoffSnzb06p24, ["attributeReport", "readResponse"]>[] = [
            {
                cluster: "customClusterEwelink",
                type: ["attributeReport", "readResponse"],
                convert: (model, msg, publish, options, meta) => {
                    if (!msg.data.occupancyZoneEnable) {
                        return;
                    }
                    const bitmap = msg.data.occupancyZoneEnable;
                    const result: KeyValue = {};
                    if (mergeFirstTwoZone) {
                        // zone 1
                        result["enable_occupancy_zone_1"] = (bitmap & 0b11) !== 0;
                        // zone 2~N
                        for (let i = 2; i <= deviceZoneCount; i++) {
                            result[`enable_occupancy_zone_${i}`] = (bitmap & (1 << i)) !== 0;
                        }
                    } else {
                        for (let i = 0; i < deviceZoneCount; i++) {
                            result[`enable_occupancy_zone_${i + 1}`] = (bitmap & (1 << i)) !== 0;
                        }
                    }
                    return result;
                },
            },
        ];

        return {
            exposes,
            fromZigbee,
            toZigbee,
            isModernExtend: true,
        };
    },
    spatialLearning(): ModernExtend {
        const commandName = "spatialLearning";

        const exposes = [
            e.enum("spatial_learning", ea.SET, ["start_learning"]).withDescription("Start space learning calibration").withCategory("config"),
            e.enum("spatial_learning_state", ea.STATE, ["Clear", "Learning", "Failed"]).withDescription("Current state of space learning"),
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: ["spatial_learning"],
                convertSet: async (entity, key, value, meta) => {
                    if (value === "start_learning") {
                        const payloadValue: number[] = [];
                        payloadValue[0] = 0x00; // Sub cmd = 0

                        // sequence (uint64_t) - timestamp
                        const seqBuffer = Buffer.alloc(8);
                        seqBuffer.writeBigUInt64LE(BigInt(Date.now()));

                        for (let i = 0; i < seqBuffer.length; i++) {
                            payloadValue[1 + i] = seqBuffer[i];
                        }
                        const payload = {data: payloadValue} as SonoffSnzb06p24["commands"][typeof commandName];

                        await entity.command<string, typeof commandName, SonoffSnzb06p24>(
                            "customClusterEwelink",
                            commandName,
                            payload,
                            defaultResponseOptions,
                        );
                    }

                    return {
                        state: {
                            spatial_learning_state: "Learning",
                        },
                    };
                },
            },
        ];

        const fromZigbee: Fz.Converter<"customClusterEwelink", SonoffSnzb06p24, ["raw"]>[] = [
            {
                cluster: "customClusterEwelink",
                type: ["raw"],
                convert: (model, msg, publish, options, meta) => {
                    const buffer = Buffer.from(msg.data);

                    const cmd = buffer[2];
                    if (![0x04].includes(cmd)) return;

                    logger.warning(`spatialLearning: received msg=${JSON.stringify(msg)}`, NS);

                    const subCmd = buffer[3];

                    // Respond to start learning
                    if (subCmd === 0x01) {
                        if (buffer.length < 20) {
                            logger.warning(`spatialLearning: subCmd=0x01 invalid payload len=${buffer.length}`, NS);
                            return;
                        }

                        const sequence = buffer.readBigUInt64LE(4);
                        const expectEndTime = buffer.readBigUInt64LE(12);

                        logger.info(
                            `spatialLearning: start response seq=${sequence.toString()} expect_end_time=${expectEndTime.toString()} === ${expectEndTime.toLocaleString()}`,
                            NS,
                        );

                        return {
                            spatial_learning_state: "Learning",
                        };
                    }

                    // Result of learning
                    if (subCmd === 0x02) {
                        if (buffer.length < 14) {
                            logger.warning(`spatialLearning: subCmd=0x02 invalid payload len=${buffer.length}`, NS);
                            return;
                        }

                        const sequence = buffer.readBigUInt64LE(4);
                        const state = buffer[12];
                        const reason = buffer[13];

                        logger.info(`spatialLearning: result seq=${sequence.toString()} state=${state} reason=${reason}`, NS);

                        if (state === 0x00 && reason === 0x00) {
                            return {spatial_learning_state: "Clear"};
                        }

                        return {spatial_learning_state: "Failed"};
                    }

                    logger.warning(`spatialLearning: unknown subCmd=0x${subCmd.toString(16).padStart(2, "0")}`, NS);
                },
            },
        ];

        return {
            exposes,
            fromZigbee,
            toZigbee,
            isModernExtend: true,
        };
    },
    programmableStepperSequence(sequences: string[]): ModernExtend {
        const stepComposite = (n: number) => {
            return e
                .composite(`step_${n}`, `step_${n}`, ea.ALL)
                .withFeature(e.binary("enable_step", ea.ALL, true, false).withDescription("Enable/disable this step."))
                .withFeature(e.binary("relay_outlet_1", ea.ALL, true, false).withDescription("Outlet 1 relay state."))
                .withFeature(e.binary("relay_outlet_2", ea.ALL, true, false).withDescription("Outlet 2 relay state."));
        };

        const exposes = sequences.map((seq) => {
            return e
                .composite(`programmable_stepper_seq${seq}`, `programmable_stepper_seq${seq}`, ea.ALL)
                .withCategory("config")
                .withDescription(`Configure programmable stepper sequence ${seq}.`)
                .withFeature(e.binary("enable_stepper", ea.ALL, true, false).withDescription("Enable/disable the stepper sequence."))
                .withFeature(
                    e
                        .numeric("switch_outlet", ea.ALL)
                        .withValueMin(1)
                        .withValueMax(2)
                        .withValueStep(1)
                        .withDescription("The outlet channel of the external trigger switch bound to this sequence."),
                )
                .withFeature(e.binary("enable_double_press", ea.ALL, true, false).withDescription("Enable/disable double press to switch steps."))
                .withFeature(
                    e
                        .numeric("double_press_interval", ea.ALL)
                        .withValueMin(0)
                        .withValueMax(32767)
                        .withValueStep(1)
                        .withUnit("ms")
                        .withDescription("Set the double press interval for step switching."),
                )
                .withFeature(stepComposite(1))
                .withFeature(stepComposite(2))
                .withFeature(stepComposite(3))
                .withFeature(stepComposite(4));
        });

        const toZigbee: Tz.Converter[] = [
            {
                key: [...sequences.map((seq) => `programmable_stepper_seq${seq}`)],
                convertSet: async (entity, key, value, meta) => {
                    utils.assertObject(value, key);

                    const array: Uint8Array = new Uint8Array(11);

                    // ZCL Array
                    array[0] = 0x01;
                    array[1] = 9;
                    array[2] = 1;

                    // Sequence configs
                    const seqStr = key.replace("programmable_stepper_seq", "");
                    const seqIndex = Number.parseInt(seqStr as string, 10) - 1;

                    array[3] = (value.enable_stepper ? 0x80 : 0x00) | (seqIndex & 0x7f);
                    array[4] = (value.switch_outlet - 1) & 0xff;
                    array[5] = (value.enable_double_press ? 0x80 : 0x00) | ((value.double_press_interval >> 8) & 0x7f);
                    array[6] = value.double_press_interval & 0xff;

                    // Steps
                    for (let i = 0; i < 4; i++) {
                        const step = value[`step_${i + 1}`] ?? {};
                        array[7 + i] = (step.enable_step ? 0x80 : 0x00) | (step.relay_outlet_1 ? 0x01 : 0x00) | (step.relay_outlet_2 ? 0x02 : 0x00);
                    }

                    await entity.write(
                        "customClusterEwelink",
                        {
                            [0x0022]: {
                                value: {
                                    elementType: 0x20,
                                    elements: array,
                                },
                                type: 0x48,
                            },
                        },
                        utils.getOptions(meta.mapped, entity),
                    );

                    return {
                        state: {
                            [key]: value,
                        },
                    };
                },
            },
        ];

        const fromZigbee: Fz.Converter<"customClusterEwelink", SonoffEwelink, ["attributeReport"]>[] = [
            {
                cluster: "customClusterEwelink",
                type: ["attributeReport"],
                convert: (model, msg) => {
                    if (!msg.data?.programmableStepperSequence) {
                        return;
                    }

                    const array = new Uint8Array(msg.data.programmableStepperSequence);
                    if (array[0] !== 0x01) {
                        return;
                    }

                    const seqCount = array[2];
                    const seqDataOffset = 3;
                    const result: KeyValueAny = {};

                    for (let i = 0; i < seqCount; i++) {
                        const offset = seqDataOffset + i * 8;

                        // Steps
                        const steps: KeyValueAny = {};
                        for (let j = 0; j < 4; j++) {
                            const currentBuffer = array[offset + 4 + j];
                            steps[`step_${j + 1}`] = {
                                enable_step: !!(currentBuffer & 0x80),
                                relay_outlet_1: !!(currentBuffer & 0x01),
                                relay_outlet_2: !!(currentBuffer & 0x02),
                            };
                        }

                        // Sequence configs
                        const seqNum = (array[offset] & 0x7f) + 1;
                        result[`programmable_stepper_seq${seqNum}`] = {
                            enable_stepper: !!(array[offset] & 0x80),
                            switch_outlet: array[offset + 1] + 1,
                            enable_double_press: !!(array[offset + 2] & 0x80),
                            double_press_interval: ((array[offset + 2] & 0x7f) << 8) | array[offset + 3],
                            ...steps,
                        };
                    }
                    return result;
                },
            },
        ];

        return {
            exposes,
            fromZigbee,
            toZigbee,
            isModernExtend: true,
        };
    },
    inchingControlSet: (args: ExternalInchingAgs = {}, maxTime = 3599.5): ModernExtend => {
        const {endpointNames = undefined} = args;
        const clusterName = "customClusterEwelink";
        const commandName = "protocolData";
        const exposes = utils.exposeEndpoints(
            e
                .composite("inching_control_set", "inching_control_set", ea.SET)
                .withCategory("config")
                .withDescription(
                    "Device Inching function Settings. The device will automatically turn off (turn on) " +
                        "after each turn on (turn off) for a specified period of time.",
                )
                .withFeature(e.binary("inching_control", ea.SET, "ENABLE", "DISABLE").withDescription("Enable/disable inching function."))
                .withFeature(
                    e
                        .numeric("inching_time", ea.SET)
                        .withDescription("Delay time for executing a inching action.")
                        .withUnit("seconds")
                        .withValueMin(0.5)
                        .withValueMax(maxTime)
                        .withValueStep(0.5),
                )
                .withFeature(
                    e
                        .binary("inching_mode", ea.SET, "ON", "OFF")
                        .withDescription(
                            "Set inching off or inching on mode. OFF: turn off automatically after each turn on. " +
                                "ON: turn on automatically after each turn off. Defaults to ON when omitted.",
                        )
                        .withValueToggle("ON"),
                ),
            endpointNames,
        );

        const toZigbee: Tz.Converter[] = [
            {
                key: ["inching_control_set"],
                convertSet: async (entity, key, value, meta) => {
                    let inchingControl = "inching_control";
                    let inchingTime = "inching_time";
                    let inchingMode = "inching_mode";

                    if (meta.endpoint_name) {
                        inchingControl = `inching_control_${meta.endpoint_name}`;
                        inchingTime = `inching_time_${meta.endpoint_name}`;
                        inchingMode = `inching_mode_${meta.endpoint_name}`;
                    }

                    utils.assertObject<Record<string, unknown>>(value, key);
                    const control = value[inchingControl];
                    // Only the exact expose values are accepted: previously any value other than "DISABLE"
                    // (e.g. "ON" or "OFF") silently enabled inching.
                    utils.validateValue(control, ["ENABLE", "DISABLE"]);
                    const mode = value[inchingMode] ?? "ON";
                    utils.validateValue(mode, ["ON", "OFF"]);

                    const tmpTime = Number(Math.round(Number(((value[inchingTime] as number) * 2).toFixed(1))).toFixed(1));

                    const payloadValue: number[] = [];
                    payloadValue[0] = 0x01; // Cmd
                    payloadValue[1] = 0x17; // SubCmd
                    payloadValue[2] = 0x07; // Length
                    payloadValue[3] = 0x80; // SeqNum

                    payloadValue[4] = 0x00; // Mode
                    if (control === "ENABLE") {
                        payloadValue[4] |= 0x80;
                    }
                    if (mode === "ON") {
                        payloadValue[4] |= 0x01;
                    }

                    if (meta.endpoint_name === "l2") {
                        payloadValue[5] = 0x01; // Channel 2
                    } else {
                        payloadValue[5] = 0x00; // Channel 1
                    }

                    payloadValue[6] = tmpTime & 0xff; // Timeout
                    payloadValue[7] = (tmpTime >> 8) & 0xff;

                    payloadValue[8] = 0x00; // Reserve
                    payloadValue[9] = 0x00;

                    payloadValue[10] = 0x00; // CheckCode
                    for (let i = 0; i < payloadValue[2] + 3; i++) {
                        payloadValue[10] ^= payloadValue[i];
                    }

                    await entity.command<typeof clusterName, typeof commandName, SonoffEwelink>(
                        clusterName,
                        commandName,
                        {data: payloadValue},
                        {manufacturerCode: Zcl.ManufacturerCode.SHENZHEN_COOLKIT_TECHNOLOGY_CO_LTD},
                    );
                    return {state: {[key]: {...value, [inchingControl]: control, [inchingMode]: mode}}};
                },
            },
        ];
        return {
            exposes: exposes,
            fromZigbee: [],
            toZigbee,
            isModernExtend: true,
        };
    },
    weeklySchedule: (): ModernExtend => {
        const scheduleDescription =
            'The preset heating schedule to use when the system mode is set to "auto" (indicated with ⏲ on the TRV). ' +
            "Up to 6 transitions can be defined per day, where a transition is expressed in the format 'HH:mm/temperature', each " +
            "separated by a space. The first transition for each day must start at 00:00 and the valid temperature range is 4-35°C " +
            "(in 0.5°C steps). The temperature will be set at the time of the first transition until the time of the next transition, " +
            "e.g. '04:00/20 10:00/25' will result in the temperature being set to 20°C at 04:00 until 10:00, when it will change to 25°C.";

        const days = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;
        type DayName = (typeof days)[number];

        const exposes = days.map((day) => e.text(`weekly_schedule_${day}`, ea.STATE_SET).withCategory("config").withDescription(scheduleDescription));

        const fromZigbee = [
            {
                cluster: "hvacThermostat",
                type: ["commandGetWeeklyScheduleRsp"],
                convert: (model, msg, publish, options, meta) => {
                    const day = Object.entries(constants.thermostatDayOfWeek).find((d) => msg.data.dayofweek & (1 << +d[0]))[1];

                    const transitions = msg.data.transitions
                        // TODO: heatSetpoint is optional, that possibly affects the return
                        .map((t: {heatSetpoint?: number; transitionTime: number}) => {
                            const totalMinutes = t.transitionTime;
                            const hours = totalMinutes / 60;
                            const rHours = Math.floor(hours);
                            const minutes = (hours - rHours) * 60;
                            const rMinutes = Math.round(minutes);
                            const strHours = rHours.toString().padStart(2, "0");
                            const strMinutes = rMinutes.toString().padStart(2, "0");

                            return `${strHours}:${strMinutes}/${t.heatSetpoint / 100}`;
                        })
                        .sort()
                        .join(" ");

                    return {
                        [`weekly_schedule_${day}`]: transitions,
                    };
                },
            } satisfies Fz.Converter<"hvacThermostat", undefined, ["commandGetWeeklyScheduleRsp"]>,
        ];

        // Helper function to parse and validate a schedule string
        const parseScheduleString = (scheduleValue: string, dayName: string) => {
            // Transition format: HH:mm/temperature
            const transitionRegex = /^(0[0-9]|1[0-9]|2[0-3]):([0-5][0-9])\/(\d+(\.5)?)$/;

            const rawTransitions = scheduleValue.split(" ").sort();

            if (rawTransitions.length > 6) {
                throw new Error(`Invalid schedule for ${dayName}: days must have no more than 6 transitions`);
            }

            const transitions = [];

            for (const transition of rawTransitions) {
                const matches = transition.match(transitionRegex);

                if (!matches) {
                    throw new Error(
                        `Invalid schedule for ${dayName}: transitions must be in format HH:mm/temperature (e.g. 12:00/15.5), found: ${transition}`,
                    );
                }

                const hour = Number.parseInt(matches[1], 10);
                const mins = Number.parseInt(matches[2], 10);
                const temp = Number.parseFloat(matches[3]);

                if (temp < 4 || temp > 35) {
                    throw new Error(`Invalid schedule for ${dayName}: temperature value must be between 4-35 (inclusive), found: ${temp}`);
                }

                transitions.push({
                    transitionTime: hour * 60 + mins,
                    heatSetpoint: Math.round(temp * 100),
                });
            }

            if (transitions[0].transitionTime !== 0) {
                throw new Error(`Invalid schedule for ${dayName}: the first transition of each day should start at 00:00`);
            }

            return {
                numoftrans: rawTransitions.length,
                transitions,
            };
        };

        // Helper function to get day bit from day name
        const getDayBit = (dayName: string): number => {
            const dayKey = utils.getKey(constants.thermostatDayOfWeek, dayName, null);
            if (dayKey === null) {
                throw new Error(`Invalid schedule: invalid day name, found: ${dayName}`);
            }
            return Number(dayKey);
        };

        // Helper function to send setWeeklySchedule command
        const sendScheduleCommand = async (
            entity: Parameters<Tz.Converter["convertSet"]>[0],
            dayofweek: number,
            numoftrans: number,
            transitions: Array<{transitionTime: number; heatSetpoint: number}>,
            meta: Parameters<Tz.Converter["convertSet"]>[3],
        ) => {
            await entity.command(
                "hvacThermostat",
                "setWeeklySchedule",
                {
                    dayofweek,
                    numoftrans,
                    mode: 1 << 0, // heat
                    transitions,
                },
                utils.getOptions(meta.mapped, entity),
            );
        };

        const toZigbee: Tz.Converter[] = [
            // Single/multi day converter with batching support
            {
                key: days.map((day) => `weekly_schedule_${day}`),
                convertSet: async (entity, key, value, meta) => {
                    utils.assertString(value, key);

                    // Extract all weekly_schedule keys from the message (if message exists)
                    const message = meta.message as Record<string, unknown> | null;
                    const scheduleKeys = message
                        ? Object.keys(message).filter(
                              (k) => k.startsWith("weekly_schedule_") && days.includes(k.replace("weekly_schedule_", "") as DayName),
                          )
                        : [];

                    // For single-key messages or when message is not available, process normally (original behavior)
                    if (scheduleKeys.length <= 1) {
                        const dayName = key.replace("weekly_schedule_", "");
                        const dayBit = getDayBit(dayName);
                        const parsed = parseScheduleString(value, dayName);

                        await sendScheduleCommand(entity, 1 << dayBit, parsed.numoftrans, parsed.transitions, meta);

                        return {state: {[key]: value}};
                    }

                    // Process all schedule keys from the message with batching
                    // Group days by their schedule string to optimize Zigbee commands
                    const scheduleGroups = new Map<string, string[]>();
                    for (const scheduleKey of scheduleKeys) {
                        const dayName = scheduleKey.replace("weekly_schedule_", "");
                        const schedule = message[scheduleKey] as string;
                        utils.assertString(schedule, scheduleKey);

                        const existing = scheduleGroups.get(schedule);
                        if (existing) {
                            existing.push(dayName);
                        } else {
                            scheduleGroups.set(schedule, [dayName]);
                        }
                    }

                    const stateUpdates: Record<string, string> = {};

                    // Send one command per unique schedule, combining days with identical schedules
                    for (const [schedule, daysWithSchedule] of scheduleGroups) {
                        // Parse and validate the schedule (only need to do once per unique schedule)
                        const parsed = parseScheduleString(schedule, daysWithSchedule.join(", "));

                        // Build dayofweek bitmask for all days with this schedule
                        let dayofweek = 0;
                        for (const dayName of daysWithSchedule) {
                            dayofweek |= 1 << getDayBit(dayName);
                            stateUpdates[`weekly_schedule_${dayName}`] = schedule;
                        }

                        await sendScheduleCommand(entity, dayofweek, parsed.numoftrans, parsed.transitions, meta);
                    }

                    return {state: stateUpdates};
                },
            },
        ];

        return {
            exposes,
            fromZigbee,
            toZigbee,
            isModernExtend: true,
        };
    },
    trvzbtWeeklySchedule: (): ModernExtend => {
        const clusterName = "customSonoffTrvzbt";
        const scheduleGroupCommandName = "scheduleGroup";
        const activeGroupKey = "schedule_active_group";
        const selectedGroupKey = "schedule_group_to_edit";
        const scheduleDescription =
            'The preset heating schedule to use when the system mode is set to "auto" (indicated with ⏲ on the TRV). ' +
            "Up to 12 transitions can be defined per day, where a transition is expressed in the format 'HH:mm/temperature', each " +
            "separated by a space. The first transition for each day must start at 00:00 and the valid temperature range is 5-30°C " +
            "(in 0.5°C steps). The temperature will be set at the time of the first transition until the time of the next transition, " +
            "e.g. '04:00/20 10:00/25' will result in the temperature being set to 20°C at 04:00 until 10:00, when it will change to 25°C.";

        const scheduleKeysFromMessage = (message: Record<string, unknown> | null): string[] => {
            return message
                ? Object.keys(message).filter(
                      (key) =>
                          key.startsWith("weekly_schedule_") &&
                          sonoffTrvzbtScheduleDays.includes(key.replace("weekly_schedule_", "") as SonoffTrvzbtScheduleDayName),
                  )
                : [];
        };

        const exposes = [
            e
                .enum(activeGroupKey, ea.ALL, Object.keys(sonoffTrvzbtScheduleGroupLookup))
                .withLabel("Weekly schedule active group")
                .withCategory("config")
                .withDescription("The schedule group currently used in Auto mode."),
            e
                .enum(selectedGroupKey, ea.ALL, Object.keys(sonoffTrvzbtScheduleGroupLookup))
                .withLabel("Weekly schedule edit group")
                .withCategory("config")
                .withDescription("Select the schedule group to view or edit its weekly schedule settings."),
            ...sonoffTrvzbtScheduleDays.map((day) =>
                e.text(`weekly_schedule_${day}`, ea.ALL).withCategory("config").withDescription(scheduleDescription),
            ),
        ];

        const sendScheduleCommand = async (
            entity: Parameters<Tz.Converter["convertSet"]>[0],
            scheduleNum: number,
            dayofweek: number,
            transitions: SonoffTrvzbtScheduleTransition[],
        ) => {
            const payload = buildSonoffTrvzbtSchedulePayload(scheduleNum, dayofweek, transitions);
            logger.info(
                `TRV-ZBT send scheduleGroup group=${toSonoffTrvzbtSchedulePublicGroup(scheduleNum)} ` +
                    `dayofweek=0x${dayofweek.toString(16).padStart(2, "0")} transitions=${JSON.stringify(transitions)} ` +
                    `payload=${formatSonoffTrvzbtPayload(payload)}`,
                NS,
            );
            await entity.command<typeof clusterName, typeof scheduleGroupCommandName, SonoffTrvzbt>(
                clusterName,
                scheduleGroupCommandName,
                {data: payload},
                disableDefaultResponseOptions,
            );
        };

        const fromZigbee = [
            {
                cluster: clusterName,
                type: ["attributeReport", "readResponse"],
                convert: (model, msg) => {
                    if (msg.data.weeklyScheduleActiveNum === undefined) return;
                    const activeNum = getValidSonoffTrvzbtScheduleGroupNum(msg.data.weeklyScheduleActiveNum);
                    if (activeNum === undefined) {
                        logger.warning(`TRV-ZBT received invalid weeklyScheduleActiveNum=${msg.data.weeklyScheduleActiveNum}`, NS);
                        return;
                    }

                    cacheSonoffTrvzbtScheduleActiveNum(activeNum, msg.endpoint, msg.device);
                    const publicGroup = toSonoffTrvzbtSchedulePublicGroup(activeNum);
                    logger.info(`TRV-ZBT received weeklyScheduleActiveNum=${publicGroup}`, NS);
                    const result: KeyValueAny = {[activeGroupKey]: publicGroup};
                    if (getCachedSonoffTrvzbtScheduleSelectedNum(msg.endpoint, msg.device) === undefined) {
                        cacheSonoffTrvzbtScheduleSelectedNum(activeNum, msg.endpoint, msg.device);
                        result[selectedGroupKey] = publicGroup;
                    }
                    return result;
                },
            } satisfies Fz.Converter<typeof clusterName, SonoffTrvzbt, ["attributeReport", "readResponse"]>,
            {
                cluster: clusterName,
                type: ["commandScheduleGroup", "raw"],
                convert: (model, msg, publish, options, meta) => {
                    let payload: Buffer;
                    if (msg.data instanceof Buffer) {
                        const parsedRawCommand = parseSWVZFRawZclCommand(msg.data);
                        if (parsedRawCommand?.commandId !== 0x13) return;
                        payload = parsedRawCommand.payload;
                    } else if ("data" in msg.data) {
                        payload = Buffer.from(msg.data.data);
                    } else {
                        return;
                    }

                    logger.info(`TRV-ZBT received scheduleGroup payload=${formatSonoffTrvzbtPayload(payload)}`, NS);
                    if (payload.length < 4 || payload[0] !== 0x01) return;
                    const readOrWrite = payload[1];
                    const scheduleNum = payload[2];
                    if (getValidSonoffTrvzbtScheduleGroupNum(scheduleNum) === undefined) return;

                    if (readOrWrite === 0x01) {
                        const status = payload[3];
                        const statusText = status === 0x00 ? "success" : "fail";
                        logger.info(
                            `TRV-ZBT parsed scheduleGroup write response group=${toSonoffTrvzbtSchedulePublicGroup(scheduleNum)} ` +
                                `status=${statusText} rawStatus=0x${status.toString(16).padStart(2, "0")}`,
                            NS,
                        );
                        if (shouldMirrorSonoffTrvzbtSelectedSchedule(scheduleNum, meta, msg.endpoint, msg.device)) {
                            return {weekly_schedule_status: statusText};
                        }
                        return;
                    }

                    if (readOrWrite !== 0x00 || payload.length < 6) return;
                    const numoftrans = payload[3];
                    const dayofweek = payload[4];
                    const mode = payload[5];
                    const hasHeatSetpoint = (mode & 0x01) !== 0;
                    const hasCoolSetpoint = (mode & 0x02) !== 0;
                    let offset = 6;
                    const transitions: SonoffTrvzbtScheduleTransition[] = [];

                    for (let i = 0; i < numoftrans; i++) {
                        if (offset + 2 > payload.length) return;
                        const transitionTime = payload.readUInt16LE(offset);
                        offset += 2;

                        let heatSetpoint = 0;
                        if (hasHeatSetpoint) {
                            if (offset + 2 > payload.length) return;
                            heatSetpoint = payload.readInt16LE(offset);
                            offset += 2;
                        }
                        if (hasCoolSetpoint) {
                            if (offset + 2 > payload.length) return;
                            offset += 2;
                        }

                        transitions.push({transitionTime, heatSetpoint});
                    }

                    const schedule = formatSonoffTrvzbtScheduleTransitions(transitions);
                    logger.info(
                        `TRV-ZBT parsed scheduleGroup read response group=${toSonoffTrvzbtSchedulePublicGroup(scheduleNum)} ` +
                            `dayofweek=0x${dayofweek.toString(16).padStart(2, "0")} mode=0x${mode.toString(16).padStart(2, "0")} ` +
                            `transitions=${JSON.stringify(transitions)} schedule=${schedule}`,
                        NS,
                    );
                    if (!shouldMirrorSonoffTrvzbtSelectedSchedule(scheduleNum, meta, msg.endpoint, msg.device)) return;
                    cacheSonoffTrvzbtScheduleSelectedNum(scheduleNum, msg.endpoint, msg.device);
                    const result: KeyValueAny = {[selectedGroupKey]: toSonoffTrvzbtSchedulePublicGroup(scheduleNum)};
                    for (const day of getSonoffTrvzbtScheduleDayNames(dayofweek)) {
                        result[`weekly_schedule_${day}`] = schedule;
                    }
                    return result;
                },
            } satisfies Fz.Converter<typeof clusterName, SonoffTrvzbt, ["commandScheduleGroup", "raw"]>,
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: [activeGroupKey],
                convertSet: async (entity, key, value, meta) => {
                    const publicGroup = assertSonoffTrvzbtSchedulePublicGroup(value, key);
                    const activeNum = toSonoffTrvzbtScheduleInternalGroup(publicGroup);
                    await entity.write<typeof clusterName, SonoffTrvzbt>(clusterName, {weeklyScheduleActiveNum: activeNum}, undefined);
                    cacheSonoffTrvzbtScheduleActiveNum(activeNum, getSonoffTrvzbtEndpoint(entity), meta.device);
                    return {state: {[key]: publicGroup}};
                },
                convertGet: async (entity) => {
                    await entity.read<typeof clusterName, SonoffTrvzbt>(clusterName, ["weeklyScheduleActiveNum"]);
                },
            },
            {
                key: [selectedGroupKey],
                convertSet: async (entity, key, value, meta) => {
                    const publicGroup = assertSonoffTrvzbtSchedulePublicGroup(value, key);
                    const selectedNum = toSonoffTrvzbtScheduleInternalGroup(publicGroup);
                    cacheSonoffTrvzbtScheduleSelectedNum(selectedNum, getSonoffTrvzbtEndpoint(entity), meta.device);

                    const message = meta.message as Record<string, unknown> | null;
                    if (scheduleKeysFromMessage(message).length === 0) {
                        await sendSonoffTrvzbtScheduleReadCommand(entity, selectedNum, "selected group read");
                    }

                    return {state: {[key]: publicGroup}};
                },
                convertGet: async (entity, key, meta) => {
                    const selectedNum = getSonoffTrvzbtScheduleSelectedNum(getSonoffTrvzbtEndpoint(entity), meta.device);
                    await sendSonoffTrvzbtScheduleReadCommand(entity, selectedNum, "selected group get");
                },
            },
            {
                key: sonoffTrvzbtScheduleDays.map((day) => `weekly_schedule_${day}`),
                convertSet: async (entity, key, value, meta) => {
                    utils.assertString(value, key);
                    const message = meta.message as Record<string, unknown> | null;
                    const selectedNum = getSonoffTrvzbtScheduleNumFromMessage(entity, meta.device, message);
                    const scheduleKeys = scheduleKeysFromMessage(message);

                    if (scheduleKeys.length <= 1) {
                        const dayName = key.replace("weekly_schedule_", "") as SonoffTrvzbtScheduleDayName;
                        const parsed = parseSonoffTrvzbtScheduleString(value, dayName);
                        await sendScheduleCommand(entity, selectedNum, 1 << getSonoffTrvzbtDayBit(dayName), parsed.transitions);
                        return {state: {[selectedGroupKey]: toSonoffTrvzbtSchedulePublicGroup(selectedNum), [key]: value}};
                    }

                    const scheduleGroups = new Map<string, SonoffTrvzbtScheduleDayName[]>();
                    for (const scheduleKey of scheduleKeys) {
                        const dayName = scheduleKey.replace("weekly_schedule_", "") as SonoffTrvzbtScheduleDayName;
                        const schedule = message[scheduleKey] as string;
                        utils.assertString(schedule, scheduleKey);
                        scheduleGroups.set(schedule, [...(scheduleGroups.get(schedule) ?? []), dayName]);
                    }

                    const stateUpdates: Record<string, string | number> = {[selectedGroupKey]: toSonoffTrvzbtSchedulePublicGroup(selectedNum)};
                    for (const [schedule, daysWithSchedule] of scheduleGroups) {
                        const parsed = parseSonoffTrvzbtScheduleString(schedule, daysWithSchedule.join(", "));
                        let dayofweek = 0;
                        for (const dayName of daysWithSchedule) {
                            dayofweek |= 1 << getSonoffTrvzbtDayBit(dayName);
                            stateUpdates[`weekly_schedule_${dayName}`] = schedule;
                        }
                        await sendScheduleCommand(entity, selectedNum, dayofweek, parsed.transitions);
                    }

                    return {state: stateUpdates};
                },
                convertGet: async (entity, key, meta) => {
                    const selectedNum = getSonoffTrvzbtScheduleSelectedNum(getSonoffTrvzbtEndpoint(entity), meta.device);
                    await sendSonoffTrvzbtScheduleReadCommand(entity, selectedNum, "send read");
                },
            },
        ];

        return {exposes, fromZigbee, toZigbee, isModernExtend: true};
    },
    trvzbtReadScheduleOnConfigure: (): ModernExtend => {
        const configure: Configure[] = [
            async (device) => {
                const endpoint = device.getEndpoint(1);
                if (!endpoint) return;

                const activeScheduleGroupId = await readSonoffTrvzbtScheduleActiveNum(endpoint, device, "configure");
                await sendSonoffTrvzbtScheduleReadCommand(endpoint, activeScheduleGroupId, "configure read");
            },
        ];

        return {configure, isModernExtend: true};
    },
    trvzbtRemoteTemperatureLinkage: (): ModernExtend => {
        const clusterName = "customSonoffTrvzbt";
        const linkageKey = "remote_temperature_linkage";
        const temperatureKey = "remote_setpoint_temperature";
        const exposes = [
            e
                .binary(linkageKey, ea.ALL, "ON", "OFF")
                .withLabel("Thermostat Linkage")
                .withCategory("config")
                .withDescription("Enables or disables target temperature linkage with the thermostat."),
            e
                .numeric(temperatureKey, ea.ALL)
                .withLabel("Thermostat Linkage Target Temperature")
                .withValueMin(sonoffTrvzbtRemoteSetpointTemperatureRange.min)
                .withValueMax(sonoffTrvzbtRemoteSetpointTemperatureRange.max)
                .withValueStep(sonoffTrvzbtRemoteSetpointTemperatureRange.step)
                .withUnit("°C")
                .withCategory("config")
                .withDescription("Target temperature received from the thermostat while linkage is enabled."),
        ];

        const writeRemoteTemperatureLinkage = async (
            entity: Zh.Endpoint | Zh.Group,
            linkage: SonoffTrvzbtRemoteTemperatureLinkage,
            temperature: number,
        ): Promise<void> => {
            const payload = buildSonoffTrvzbtRemoteTemperatureLinkage(linkage, temperature);
            await entity.write(
                clusterName,
                {
                    [0x601e]: {
                        value: {elementType: Zcl.DataType.UINT8, elements: payload},
                        type: Zcl.DataType.ARRAY,
                    },
                },
                undefined,
            );
        };

        const fromZigbee: Fz.Converter<typeof clusterName, SonoffTrvzbt, ["attributeReport", "readResponse"]>[] = [
            {
                cluster: clusterName,
                type: ["attributeReport", "readResponse"],
                convert: (model, msg) => {
                    if (msg.data.remoteAttributeLinkage === undefined) return;
                    return parseSonoffTrvzbtRemoteTemperatureLinkage(msg.data.remoteAttributeLinkage);
                },
            },
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: [linkageKey],
                convertSet: async (entity, key, value, meta) => {
                    const message = meta.message ?? {};
                    const state = meta.state ?? {};

                    const linkage = assertSonoffTrvzbtRemoteTemperatureLinkage(value, key);
                    if (linkage === "OFF") {
                        const temperatureValue = message[temperatureKey] ?? state[temperatureKey];
                        const temperature = isSonoffTrvzbtRemoteSetpointTemperature(temperatureValue) ? temperatureValue : 0;
                        await writeRemoteTemperatureLinkage(entity, linkage, temperature);
                    }
                    return {state: {[linkageKey]: linkage}};
                },
                convertGet: async (entity) => {
                    await entity.read<typeof clusterName, SonoffTrvzbt>(clusterName, ["remoteAttributeLinkage"]);
                },
            },
            {
                key: [temperatureKey],
                convertSet: async (entity, key, value, meta) => {
                    const message = meta.message ?? {};
                    const state = meta.state ?? {};

                    const temperature = assertSonoffTrvzbtRemoteSetpointTemperature(value, key);
                    const linkageValue = message[linkageKey] ?? state[linkageKey];
                    const linkage = linkageValue === undefined ? "OFF" : assertSonoffTrvzbtRemoteTemperatureLinkage(linkageValue, linkageKey);
                    if (linkage === "ON") {
                        await writeRemoteTemperatureLinkage(entity, linkage, temperature);
                    }
                    return {state: {[temperatureKey]: temperature}};
                },
                convertGet: async (entity) => {
                    await entity.read<typeof clusterName, SonoffTrvzbt>(clusterName, ["remoteAttributeLinkage"]);
                },
            },
        ];

        return {exposes, fromZigbee, toZigbee, isModernExtend: true};
    },
    trvzbtFaultCode: (): ModernExtend => {
        const clusterName = "customSonoffTrvzbt";
        const key = "fault_status";
        const exposes = [
            e
                .text(key, ea.STATE_GET)
                .withLabel("Fault status")
                .withCategory("diagnostic")
                .withDescription("Reports the current device fault condition."),
        ];

        const fromZigbee: Fz.Converter<typeof clusterName, SonoffTrvzbt, ["attributeReport", "readResponse"]>[] = [
            {
                cluster: clusterName,
                type: ["attributeReport", "readResponse"],
                convert: (model, msg) => {
                    if (msg.data.faultCode === undefined) return;
                    return {[key]: formatSonoffTrvzbtFaultCode(msg.data.faultCode)};
                },
            },
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: [key],
                convertGet: async (entity) => {
                    await entity.read<typeof clusterName, SonoffTrvzbt>(clusterName, ["faultCode"]);
                },
            },
        ];

        return {exposes, fromZigbee, toZigbee, isModernExtend: true};
    },
    trvValveOpening: (): ModernExtend =>
        m.numeric<"customSonoffTrvzbt", SonoffTrvzbt>({
            name: "valve_opening",
            cluster: "customSonoffTrvzbt",
            attribute: "valveOpeningRatio",
            entityCategory: "diagnostic",
            description: "Current valve opening percentage.",
            valueMin: 0,
            valueMax: 100,
            unit: "%",
            access: "STATE_GET",
            fzConvert: (model, msg) => {
                const opening = msg.data.valveOpeningRatio;
                // Herdsman decodes the reserved UINT8 value 0xff as NaN.
                if (typeof opening !== "number" || Number.isNaN(opening) || opening < 0 || opening > 100) {
                    return;
                }

                return {valve_opening: opening};
            },
        }),
    motorTravelCalibrationStatus: (): ModernExtend => {
        const clusterName = "customSonoffTrvzbt";
        const key = "motor_travel_calibration_status";
        const exposes = [e.text(key, ea.STATE_GET).withCategory("diagnostic").withDescription("Motor travel calibration status")];

        const fromZigbee: Fz.Converter<typeof clusterName, SonoffTrvzbt, ["attributeReport", "readResponse"]>[] = [
            {
                cluster: clusterName,
                type: ["attributeReport", "readResponse"],
                convert: (model, msg) => {
                    if (msg.data.motorTravelCalibrationStatus === undefined) return;
                    return {[key]: formatMotorTravelCalibrationStatus(msg.data.motorTravelCalibrationStatus)};
                },
            },
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: [key],
                convertGet: async (entity) => {
                    await entity.read<typeof clusterName, SonoffTrvzbt>(clusterName, ["motorTravelCalibrationStatus"]);
                },
            },
        ];

        return {exposes, fromZigbee, toZigbee, isModernExtend: true};
    },
    trvzbtHvacNotification: (): ModernExtend => {
        const clusterName = "customSonoffTrvzbt";
        const exposes = [
            e.binary("open_window_detected", ea.STATE, true, false).withDescription("Indicates whether open window detection was triggered."),
        ];
        const fromZigbee: Fz.Converter<typeof clusterName, SonoffTrvzbt, ["attributeReport", "readResponse"]>[] = [
            {
                cluster: clusterName,
                type: ["attributeReport", "readResponse"],
                convert: (model, msg) => {
                    if (msg.data.hvacMessageNotification === undefined) return;
                    const data = Buffer.from(Array.from(msg.data.hvacMessageNotification));
                    if (data.length < 3 || data[0] !== 0x00 || data[1] < 1) return;
                    return {open_window_detected: data[2] === 0x01};
                },
            },
        ];

        return {exposes, fromZigbee, toZigbee: [], isModernExtend: true};
    },
    trvzbtBluetoothPairing: (): ModernExtend => {
        const clusterName = "customSonoffTrvzbt";
        const commandName = "bluetoothPairing";
        const exposes = [
            e.enum("bluetooth_pairing", ea.SET, ["start", "stop"]).withDescription("Start or stop TRV-ZBT Bluetooth pairing mode."),
            e.enum("bluetooth_pairing_status", ea.STATE, ["success", "fail"]).withDescription("Result of the Bluetooth pairing command."),
        ];
        const fromZigbee: Fz.Converter<typeof clusterName, SonoffTrvzbt, ["raw"]>[] = [
            {
                cluster: clusterName,
                type: ["raw"],
                convert: (model, msg) => {
                    if (!(msg.data instanceof Buffer)) return;
                    const parsedRawCommand = parseSWVZFRawZclCommand(msg.data);
                    if (parsedRawCommand?.commandId !== 0x10) return;
                    const payload = parsedRawCommand.payload;
                    if (payload.length < 2 || payload[0] !== 0x03) return;
                    return {bluetooth_pairing_status: payload[1] === 0x00 ? "success" : "fail"};
                },
            },
        ];
        const toZigbee: Tz.Converter[] = [
            {
                key: ["bluetooth_pairing"],
                convertSet: async (entity, key, value) => {
                    utils.assertString(value, key);
                    const eventType = value === "start" ? 0x01 : value === "stop" ? 0x02 : undefined;
                    if (eventType === undefined) {
                        throw new Error(`Invalid ${key}: expected start or stop`);
                    }
                    await entity.command<typeof clusterName, typeof commandName, SonoffTrvzbt>(
                        clusterName,
                        commandName,
                        {data: [0x03, 0x01, eventType]},
                        disableDefaultResponseOptions,
                    );
                    return {state: {[key]: value}};
                },
            },
        ];

        return {exposes, fromZigbee, toZigbee, isModernExtend: true};
    },
    trvzbtTemporaryMode: (): ModernExtend => {
        const clusterName = "customSonoffTrvzbt";
        const modeKey = "temporary_mode_mode";
        const durationKey = "temporary_mode_duration";
        const targetTemperatureKey = "temporary_mode_target_temperature";
        const exposes = [
            e
                .enum(modeKey, ea.ALL, [...sonoffTemporaryModeValues])
                .withDescription("Temporary mode: Boost heats at 30°C; Timer uses a custom temperature and duration."),
            e
                .numeric(durationKey, ea.ALL)
                .withValueMin(1)
                .withValueMax(1440)
                .withValueStep(1)
                .withUnit("minutes")
                .withDescription(
                    "Boost Mode: Sets maximum TRV temperature for up to 180 minutes. Timer Mode: Customizes temperature and duration, up to 24 hours.",
                ),
            e
                .numeric(targetTemperatureKey, ea.ALL)
                .withValueMin(sonoffTrvzbtTargetTemperatureRange.min)
                .withValueMax(sonoffTrvzbtTargetTemperatureRange.max)
                .withValueStep(sonoffTrvzbtTargetTemperatureRange.step)
                .withUnit("°C")
                .withDescription("Target temperature used in timer mode."),
        ];

        const fromZigbee: Fz.Converter<typeof clusterName, SonoffTrvzbt, ["attributeReport", "readResponse"]>[] = [
            {
                cluster: clusterName,
                type: ["attributeReport", "readResponse"],
                convert: (model, msg, publish, options, meta) => {
                    if (
                        msg.data.temporaryMode === undefined &&
                        msg.data.temporaryModeTime === undefined &&
                        msg.data.temporaryModeTemp === undefined
                    ) {
                        return;
                    }
                    const mode =
                        msg.data.temporaryMode === undefined
                            ? undefined
                            : utils.getFromLookupByValue(msg.data.temporaryMode, sonoffTrvzbtTemporaryModeLookup, undefined);
                    let duration: number | undefined;
                    if (msg.data.temporaryModeTime !== undefined) {
                        utils.assertNumber(msg.data.temporaryModeTime);
                        duration = msg.data.temporaryModeTime / 60;
                    }
                    let targetTemperature: number | undefined;
                    if (msg.data.temporaryModeTemp !== undefined) {
                        utils.assertNumber(msg.data.temporaryModeTemp);
                        targetTemperature = msg.data.temporaryModeTemp / sonoffTrvzbtTemporaryModeTemperatureScale;
                    }
                    return getSonoffTemporaryModeResult(resolveSonoffTemporaryModeReport(meta.state, mode, duration, targetTemperature));
                },
            },
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: [modeKey, durationKey, targetTemperatureKey],
                convertSet: async (entity, property, value, meta) => {
                    const {state, modeWasProvided} = resolveSonoffTemporaryModeSet(meta, property, value);
                    if (state.mode === "disabled") {
                        if (modeWasProvided) {
                            await entity.write<typeof clusterName, SonoffTrvzbt>(
                                clusterName,
                                {temporaryMode: sonoffTrvzbtTemporaryModeLookup.disabled},
                                undefined,
                            );
                        }
                    } else {
                        await entity.write<typeof clusterName, SonoffTrvzbt>(
                            clusterName,
                            {temporaryModeTime: Math.round(state.duration * 60)},
                            undefined,
                        );
                        await entity.write<typeof clusterName, SonoffTrvzbt>(
                            clusterName,
                            {temporaryModeTemp: Math.round(state.targetTemperature * sonoffTrvzbtTemporaryModeTemperatureScale)},
                            undefined,
                        );
                        await entity.write<typeof clusterName, SonoffTrvzbt>(
                            clusterName,
                            {temporaryMode: sonoffTrvzbtTemporaryModeLookup[state.mode]},
                            undefined,
                        );
                    }
                    return {state: getSonoffTemporaryModeResult(state)};
                },
                convertGet: async (entity) => {
                    await entity.read<typeof clusterName, SonoffTrvzbt>(clusterName, ["temporaryMode", "temporaryModeTime", "temporaryModeTemp"]);
                },
            },
        ];

        return {exposes, fromZigbee, toZigbee, isModernExtend: true};
    },
    trvzbtTemperatureControlHistory: (): ModernExtend => {
        const clusterName = "customSonoffTrvzbt";
        const commandName = "readTemperatureControlHistory";
        const typeLookup = {day: 0x00, month: 0x01, half_year: 0x02} as const;
        const typeBySubCommand = {0: "day", 1: "month", 2: "half_year"} as const;
        const exposes = [
            e
                .composite("read_temperature_control_history", "read_temperature_control_history", ea.SET)
                .withDescription("Read TRV-ZBT temperature control history.")
                .withFeature(e.enum("type", ea.SET, Object.keys(typeLookup)))
                .withFeature(
                    e
                        .composite("time_range", "time_range", ea.SET)
                        .withFeature(e.text("start", ea.SET).withDescription("Start time in ISO format with timezone."))
                        .withFeature(e.text("end", ea.SET).withDescription("End time in ISO format with timezone.")),
                ),
            e
                .text("temperature_control_history", ea.STATE)
                .withCategory("diagnostic")
                .withHomeAssistant({enabledByDefault: false})
                .withDescription("Last decoded TRV-ZBT temperature control history response."),
        ];

        const fromZigbee: Fz.Converter<typeof clusterName, SonoffTrvzbt, ["raw"]>[] = [
            {
                cluster: clusterName,
                type: ["raw"],
                convert: (model, msg, publish, options, meta) => {
                    if (!(msg.data instanceof Buffer)) return;
                    const parsedRawCommand = parseSWVZFRawZclCommand(msg.data);
                    if (parsedRawCommand?.commandId !== 0x0e) return;
                    const payload = parsedRawCommand.payload;
                    logger.info(`TRV-ZBT received temperature control history payload=${formatSonoffTrvzbtPayload(payload)}`, NS);
                    if (payload.length < 2) return;

                    const subCmd = payload[0];
                    const type = typeBySubCommand[subCmd as keyof typeof typeBySubCommand];
                    if (!type) return;
                    const status = payload[1];
                    const cacheKey = getSonoffTrvzbtTemperatureControlHistoryCacheKey(msg.endpoint, msg.device ?? meta?.device);
                    const respCacheKey = cacheKey ? getSonoffTrvzbtTemperatureControlHistoryRespCacheKey(cacheKey, subCmd) : undefined;

                    if (status !== 0x00) {
                        if (cacheKey) {
                            clearSonoffTrvzbtTemperatureControlHistoryCache(cacheKey, subCmd);
                        }
                        logger.error(`TRV-ZBT read temperature control history failed status=${status} subCmd=${subCmd}`, NS);
                        return;
                    }
                    if (payload.length < sonoffTrvzbtTemperatureControlHistoryValueOffset) return;
                    if (!cacheKey || !respCacheKey) {
                        logger.error(
                            `TRV-ZBT missing temperature control history request context for subCmd=${subCmd}; it may have timed out, please try again`,
                            NS,
                        );
                        return;
                    }

                    const now = Date.now();
                    const request = sonoffTrvzbtTemperatureControlHistoryReqCache[cacheKey]?.[subCmd];
                    if (request && now - request.updatedAt > sonoffTrvzbtTemperatureControlHistoryCacheTimeoutMs) {
                        clearSonoffTrvzbtTemperatureControlHistoryCache(cacheKey, subCmd);
                    }
                    const currentRequest = sonoffTrvzbtTemperatureControlHistoryReqCache[cacheKey]?.[subCmd];
                    if (!currentRequest) {
                        logger.error(
                            `TRV-ZBT missing temperature control history request context for subCmd=${subCmd}; it may have timed out, please try again`,
                            NS,
                        );
                        return;
                    }

                    const total = payload.readUInt16LE(2);
                    const current = payload.readUInt16LE(4);
                    const dataType = payload[6];
                    if (total === 0 || current >= total) {
                        logger.error(`TRV-ZBT invalid temperature control history total=${total} current=${current} subCmd=${subCmd}`, NS);
                        return;
                    }
                    currentRequest.updatedAt = now;

                    const values: number[] = [];
                    for (let offset = sonoffTrvzbtTemperatureControlHistoryValueOffset; offset + 1 < payload.length; offset += 2) {
                        const raw = payload.readInt16LE(offset);
                        values.push(raw === -1 ? Number.NaN : raw / 10);
                    }

                    let state = sonoffTrvzbtTemperatureControlHistoryRespCache[respCacheKey];
                    if (!state || state.total !== total || now - state.updatedAt > sonoffTrvzbtTemperatureControlHistoryCacheTimeoutMs) {
                        state = {total, packets: {}, updatedAt: now};
                        sonoffTrvzbtTemperatureControlHistoryRespCache[respCacheKey] = state;
                    }
                    state.packets[current] = {current, dataType, values};
                    state.updatedAt = now;

                    if (!isSonoffTrvzbtTemperatureControlHistoryComplete(state)) {
                        return;
                    }

                    const result = buildSonoffTrvzbtTemperatureControlHistoryResult(currentRequest, state);
                    clearSonoffTrvzbtTemperatureControlHistoryCache(cacheKey, subCmd);
                    logger.info(`TRV-ZBT parsed temperature control history ${JSON.stringify(result)}`, NS);
                    return {temperature_control_history: result};
                },
            },
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: ["read_temperature_control_history"],
                convertSet: async (entity, key, value, meta) => {
                    utils.assertObject(value, key);
                    const type = String(value.type) as keyof typeof typeLookup;
                    const subCmd = typeLookup[type];
                    if (subCmd === undefined) {
                        throw new Error(`Invalid ${key}.type: expected day, month or half_year`);
                    }
                    const timeRange = utils.isObject(value.time_range) ? value.time_range : undefined;
                    const timeStart = utils.isString(timeRange?.start) ? timeRange.start : undefined;
                    const timeEnd = utils.isString(timeRange?.end) ? timeRange.end : undefined;
                    if (!timeStart || !timeEnd) {
                        throw new Error(`Invalid ${key}: time_range.start and time_range.end are required ISO datetimes with timezone`);
                    }

                    const startUtcSec = parseIsoWithOffsetToUtcSeconds(timeStart);
                    const endUtcSec = parseIsoWithOffsetToUtcSeconds(timeEnd);
                    if (startUtcSec === undefined || endUtcSec === undefined) {
                        throw new Error(`Invalid ${key}: expected ISO 8601 datetimes with timezone offset`);
                    }
                    const offsetSeconds = getRuntimeLocalOffsetSeconds(Math.floor(Date.now() / 1000));
                    const startDeviceSec = utcToDeviceLocal2000Seconds(startUtcSec, offsetSeconds);
                    const endDeviceSec = utcToDeviceLocal2000Seconds(endUtcSec, offsetSeconds);
                    if (startDeviceSec < 0 || startDeviceSec > 0xffffffff || endDeviceSec < 0 || endDeviceSec > 0xffffffff) {
                        throw new Error(`Invalid ${key}: converted device time is out of range`);
                    }
                    if (endDeviceSec < startDeviceSec) {
                        throw new Error(`Invalid ${key}: time_range.end earlier than time_range.start`);
                    }
                    const displayOffsetSeconds = getSonoffTrvzbtTemperatureControlHistoryDisplayOffsetSeconds(timeStart) ?? offsetSeconds;

                    const payload = Buffer.alloc(11);
                    payload[0] = subCmd;
                    payload.writeUInt32LE(startDeviceSec, 1);
                    payload.writeUInt32LE(endDeviceSec, 5);
                    payload.writeUInt16LE(0xffff, 9);
                    const cacheKey = getSonoffTrvzbtTemperatureControlHistoryCacheKey(entity as Zh.Endpoint, meta?.device);
                    if (cacheKey) {
                        sonoffTrvzbtTemperatureControlHistoryReqCache[cacheKey] ??= {};
                        sonoffTrvzbtTemperatureControlHistoryReqCache[cacheKey][subCmd] = {
                            type,
                            startDevice: startDeviceSec,
                            endDevice: endDeviceSec,
                            startUTC: startUtcSec,
                            endUTC: endUtcSec,
                            displayOffsetSeconds,
                            offsetSeconds,
                            timeRange: {start: timeStart, end: timeEnd},
                            updatedAt: Date.now(),
                        };
                        delete sonoffTrvzbtTemperatureControlHistoryRespCache[getSonoffTrvzbtTemperatureControlHistoryRespCacheKey(cacheKey, subCmd)];
                    }
                    logger.info(
                        `TRV-ZBT send temperature control history read type=${type} timeStart=${timeStart} timeEnd=${timeEnd} deviceStart=${startDeviceSec} deviceEnd=${endDeviceSec} payload=${formatSonoffTrvzbtPayload(payload)}`,
                        NS,
                    );
                    await entity.command<typeof clusterName, typeof commandName, SonoffTrvzbt>(
                        clusterName,
                        commandName,
                        {data: Array.from(payload)},
                        disableDefaultResponseOptions,
                    );
                    return {state: {[key]: {type, time_range: {start: timeStart, end: timeEnd}}}};
                },
            },
        ];

        return {exposes, fromZigbee, toZigbee, isModernExtend: true};
    },
    tpWgzbaTemperatureControlHistory: (): ModernExtend => {
        const clusterName = "customSonoffTpWgzba";
        const commandName = "readTemperatureControlHistory";
        const typeLookup = {day: 0x00, month: 0x01, half_year: 0x02} as const;
        const typeBySubCommand = {0: "day", 1: "month", 2: "half_year"} as const;
        const exposes = [
            e
                .composite("read_temperature_control_history", "read_temperature_control_history", ea.SET)
                .withDescription("Read TP-WGZBA temperature control history.")
                .withFeature(e.enum("type", ea.SET, Object.keys(typeLookup)))
                .withFeature(
                    e
                        .composite("time_range", "time_range", ea.SET)
                        .withFeature(e.text("start", ea.SET).withDescription("Start time in ISO format with timezone."))
                        .withFeature(e.text("end", ea.SET).withDescription("End time in ISO format with timezone.")),
                ),
            e
                .text("temperature_control_history", ea.STATE)
                .withCategory("diagnostic")
                .withHomeAssistant({enabledByDefault: false})
                .withDescription("Last decoded TP-WGZBA temperature control history response."),
        ];

        const fromZigbee: Fz.Converter<typeof clusterName, SonoffTpWgzba, ["raw"]>[] = [
            {
                cluster: clusterName,
                type: ["raw"],
                convert: (model, msg, publish, options, meta) => {
                    if (!(msg.data instanceof Buffer)) return;
                    const parsedRawCommand = parseSWVZFRawZclCommand(msg.data);
                    if (parsedRawCommand?.commandId !== 0x0e) return;
                    const payload = parsedRawCommand.payload;
                    logger.info(`TP-WGZBA received temperature control history payload=${formatSonoffTrvzbtPayload(payload)}`, NS);
                    if (payload.length < 2) return;

                    const subCmd = payload[0];
                    const type = typeBySubCommand[subCmd as keyof typeof typeBySubCommand];
                    if (!type) return;
                    const status = payload[1];
                    const cacheKey = getSonoffTpWgzbaTemperatureControlHistoryCacheKey(msg.endpoint, msg.device ?? meta?.device);
                    const respCacheKey = cacheKey ? getSonoffTpWgzbaTemperatureControlHistoryRespCacheKey(cacheKey, subCmd) : undefined;

                    if (status !== 0x00) {
                        if (cacheKey) {
                            clearSonoffTpWgzbaTemperatureControlHistoryCache(cacheKey, subCmd);
                        }
                        logger.error(`TP-WGZBA read temperature control history failed status=${status} subCmd=${subCmd}`, NS);
                        return;
                    }
                    if (payload.length < sonoffTpWgzbaTemperatureControlHistoryValueOffset) return;
                    if (!cacheKey || !respCacheKey) {
                        logger.error(
                            `TP-WGZBA missing temperature control history request context for subCmd=${subCmd}; it may have timed out, please try again`,
                            NS,
                        );
                        return;
                    }

                    const now = Date.now();
                    const request = sonoffTpWgzbaTemperatureControlHistoryReqCache[cacheKey]?.[subCmd];
                    if (request && now - request.updatedAt > sonoffTpWgzbaTemperatureControlHistoryCacheTimeoutMs) {
                        clearSonoffTpWgzbaTemperatureControlHistoryCache(cacheKey, subCmd);
                    }
                    const currentRequest = sonoffTpWgzbaTemperatureControlHistoryReqCache[cacheKey]?.[subCmd];
                    if (!currentRequest) {
                        logger.error(
                            `TP-WGZBA missing temperature control history request context for subCmd=${subCmd}; it may have timed out, please try again`,
                            NS,
                        );
                        return;
                    }

                    const total = payload.readUInt16LE(2);
                    const current = payload.readUInt16LE(4);
                    const dataType = payload[6];
                    if (total === 0 || current >= total) {
                        logger.error(`TP-WGZBA invalid temperature control history total=${total} current=${current} subCmd=${subCmd}`, NS);
                        return;
                    }
                    currentRequest.updatedAt = now;

                    const values: number[] = [];
                    for (let offset = sonoffTpWgzbaTemperatureControlHistoryValueOffset; offset + 1 < payload.length; offset += 2) {
                        const raw = payload.readInt16LE(offset);
                        values.push(raw === -1 ? Number.NaN : raw / 10);
                    }

                    let state = sonoffTpWgzbaTemperatureControlHistoryRespCache[respCacheKey];
                    if (!state || state.total !== total || now - state.updatedAt > sonoffTpWgzbaTemperatureControlHistoryCacheTimeoutMs) {
                        state = {total, packets: {}, updatedAt: now};
                        sonoffTpWgzbaTemperatureControlHistoryRespCache[respCacheKey] = state;
                    }
                    state.packets[current] = {current, dataType, values};
                    state.updatedAt = now;

                    if (!isSonoffTrvzbtTemperatureControlHistoryComplete(state)) {
                        return;
                    }

                    const result = buildSonoffTpWgzbaTemperatureControlHistoryResult(currentRequest, state);
                    clearSonoffTpWgzbaTemperatureControlHistoryCache(cacheKey, subCmd);
                    logger.info(`TP-WGZBA parsed temperature control history ${JSON.stringify(result)}`, NS);
                    return {temperature_control_history: result};
                },
            },
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: ["read_temperature_control_history"],
                convertSet: async (entity, key, value, meta) => {
                    utils.assertObject(value, key);
                    const type = String(value.type) as keyof typeof typeLookup;
                    const subCmd = typeLookup[type];
                    if (subCmd === undefined) {
                        throw new Error(`Invalid ${key}.type: expected day, month or half_year`);
                    }
                    const timeRange = utils.isObject(value.time_range) ? value.time_range : undefined;
                    const timeStart = utils.isString(timeRange?.start) ? timeRange.start : undefined;
                    const timeEnd = utils.isString(timeRange?.end) ? timeRange.end : undefined;
                    if (!timeStart || !timeEnd) {
                        throw new Error(`Invalid ${key}: time_range.start and time_range.end are required ISO datetimes with timezone`);
                    }

                    const startUtcSec = parseIsoWithOffsetToUtcSeconds(timeStart);
                    const endUtcSec = parseIsoWithOffsetToUtcSeconds(timeEnd);
                    if (startUtcSec === undefined || endUtcSec === undefined) {
                        throw new Error(`Invalid ${key}: expected ISO 8601 datetimes with timezone offset`);
                    }
                    const offsetSeconds = getRuntimeLocalOffsetSeconds(Math.floor(Date.now() / 1000));
                    const startDeviceSec = utcToDeviceLocal2000Seconds(startUtcSec, offsetSeconds);
                    const endDeviceSec = utcToDeviceLocal2000Seconds(endUtcSec, offsetSeconds);
                    if (startDeviceSec < 0 || startDeviceSec > 0xffffffff || endDeviceSec < 0 || endDeviceSec > 0xffffffff) {
                        throw new Error(`Invalid ${key}: converted device time is out of range`);
                    }
                    if (endDeviceSec < startDeviceSec) {
                        throw new Error(`Invalid ${key}: time_range.end earlier than time_range.start`);
                    }
                    const displayOffsetSeconds = getSonoffTrvzbtTemperatureControlHistoryDisplayOffsetSeconds(timeStart) ?? offsetSeconds;

                    const payload = Buffer.alloc(11);
                    payload[0] = subCmd;
                    payload.writeUInt32LE(startDeviceSec, 1);
                    payload.writeUInt32LE(endDeviceSec, 5);
                    payload.writeUInt16LE(0xffff, 9);
                    const cacheKey = getSonoffTpWgzbaTemperatureControlHistoryCacheKey(entity as Zh.Endpoint, meta?.device);
                    if (cacheKey) {
                        sonoffTpWgzbaTemperatureControlHistoryReqCache[cacheKey] ??= {};
                        sonoffTpWgzbaTemperatureControlHistoryReqCache[cacheKey][subCmd] = {
                            type,
                            startDevice: startDeviceSec,
                            endDevice: endDeviceSec,
                            startUTC: startUtcSec,
                            endUTC: endUtcSec,
                            displayOffsetSeconds,
                            offsetSeconds,
                            timeRange: {start: timeStart, end: timeEnd},
                            updatedAt: Date.now(),
                        };
                        delete sonoffTpWgzbaTemperatureControlHistoryRespCache[
                            getSonoffTpWgzbaTemperatureControlHistoryRespCacheKey(cacheKey, subCmd)
                        ];
                    }
                    logger.info(
                        `TP-WGZBA send temperature control history read type=${type} timeStart=${timeStart} timeEnd=${timeEnd} deviceStart=${startDeviceSec} deviceEnd=${endDeviceSec} payload=${formatSonoffTrvzbtPayload(payload)}`,
                        NS,
                    );
                    await entity.command<typeof clusterName, typeof commandName, SonoffTpWgzba>(
                        clusterName,
                        commandName,
                        {data: Array.from(payload)},
                        disableDefaultResponseOptions,
                    );
                    return {state: {[key]: {type, time_range: {start: timeStart, end: timeEnd}}}};
                },
            },
        ];

        return {exposes, fromZigbee, toZigbee, isModernExtend: true};
    },
    tpWgzbaWeeklySchedule: (): ModernExtend => {
        const clusterName = "customSonoffTpWgzba";
        const commandName = "scheduleGroup";
        const activeGroupKey = "schedule_active_group";
        const selectedGroupKey = "schedule_group_to_edit";
        const scheduleDescription =
            'The preset heating schedule to use when the system mode is set to "auto". ' +
            "Up to 12 transitions can be defined per day, where a transition is expressed in the format 'HH:mm/temperature'. " +
            "The first transition for each day must start at 00:00 and the valid temperature range is 5-30°C.";

        const scheduleKeysFromMessage = (message?: Record<string, unknown> | null): string[] => {
            return message
                ? Object.keys(message).filter(
                      (key) =>
                          key.startsWith("weekly_schedule_") &&
                          sonoffTrvzbtScheduleDays.includes(key.replace("weekly_schedule_", "") as SonoffTrvzbtScheduleDayName),
                  )
                : [];
        };

        const exposes = [
            e
                .enum(activeGroupKey, ea.ALL, Object.keys(sonoffTpWgzbaScheduleGroupLookup))
                .withCategory("config")
                .withDescription("The schedule group currently used in Auto mode."),
            e
                .enum(selectedGroupKey, ea.ALL, Object.keys(sonoffTpWgzbaScheduleGroupLookup))
                .withCategory("config")
                .withDescription("Select the schedule group to view or edit."),
            ...sonoffTrvzbtScheduleDays.map((day) =>
                e.text(`weekly_schedule_${day}`, ea.ALL).withCategory("config").withDescription(scheduleDescription),
            ),
        ];

        const sendScheduleCommand = async (
            entity: Parameters<Tz.Converter["convertSet"]>[0],
            scheduleNum: number,
            dayofweek: number,
            transitions: SonoffTrvzbtScheduleTransition[],
        ) => {
            const payload = buildSonoffTrvzbtSchedulePayload(scheduleNum, dayofweek, transitions);
            logger.info(
                `TP-WGZBA send scheduleGroup group=${toSonoffTpWgzbaSchedulePublicGroup(scheduleNum)} dayofweek=0x${dayofweek.toString(16).padStart(2, "0")} transitions=${JSON.stringify(transitions)} payload=${formatSonoffTrvzbtPayload(payload)}`,
                NS,
            );
            await entity.command<typeof clusterName, typeof commandName, SonoffTpWgzba>(
                clusterName,
                commandName,
                {data: payload},
                disableDefaultResponseOptions,
            );
        };

        const fromZigbee = [
            {
                cluster: clusterName,
                type: ["attributeReport", "readResponse"],
                convert: (model, msg) => {
                    if (msg.data.weeklyScheduleActiveNum === undefined) return;
                    const activeNum = getValidSonoffTpWgzbaScheduleGroupNum(msg.data.weeklyScheduleActiveNum);
                    if (activeNum === undefined) {
                        logger.warning(`TP-WGZBA received invalid weeklyScheduleActiveNum=${msg.data.weeklyScheduleActiveNum}`, NS);
                        return;
                    }

                    cacheSonoffTpWgzbaScheduleActiveNum(activeNum, msg.endpoint, msg.device);
                    const publicGroup = toSonoffTpWgzbaSchedulePublicGroup(activeNum);
                    logger.info(`TP-WGZBA received weeklyScheduleActiveNum=${publicGroup}`, NS);

                    const result: KeyValueAny = {[activeGroupKey]: publicGroup};
                    if (getCachedSonoffTpWgzbaScheduleSelectedNum(msg.endpoint, msg.device) === undefined) {
                        cacheSonoffTpWgzbaScheduleSelectedNum(activeNum, msg.endpoint, msg.device);
                        result[selectedGroupKey] = publicGroup;
                    }
                    return result;
                },
            } satisfies Fz.Converter<typeof clusterName, SonoffTpWgzba, ["attributeReport", "readResponse"]>,
            {
                cluster: clusterName,
                type: ["raw"],
                convert: (model, msg, publish, options, meta) => {
                    if (!(msg.data instanceof Buffer)) return;
                    const parsedRawCommand = parseSWVZFRawZclCommand(msg.data);
                    if (parsedRawCommand?.commandId !== 0x13) return;

                    const payload = parsedRawCommand.payload;
                    logger.info(`TP-WGZBA received scheduleGroup payload=${formatSonoffTrvzbtPayload(payload)}`, NS);
                    if (payload.length < 4 || payload[0] !== 0x01) return;
                    const readOrWrite = payload[1];
                    const scheduleNum = getValidSonoffTpWgzbaScheduleGroupNum(payload[2]);
                    if (scheduleNum === undefined) return;

                    if (readOrWrite === 0x01) {
                        const status = payload[3];
                        logger.info(
                            `TP-WGZBA parsed scheduleGroup write response group=${toSonoffTpWgzbaSchedulePublicGroup(scheduleNum)} rawStatus=0x${status.toString(16).padStart(2, "0")}`,
                            NS,
                        );
                        return;
                    }

                    if (readOrWrite !== 0x00 || payload.length < 6) return;
                    const numoftrans = payload[3];
                    const dayofweek = payload[4];
                    const mode = payload[5];
                    const hasHeatSetpoint = (mode & 0x01) !== 0;
                    const hasCoolSetpoint = (mode & 0x02) !== 0;
                    let offset = 6;
                    const transitions: SonoffTrvzbtScheduleTransition[] = [];

                    for (let i = 0; i < numoftrans; i++) {
                        if (offset + 2 > payload.length) return;
                        const transitionTime = payload.readUInt16LE(offset);
                        offset += 2;

                        let heatSetpoint = 0;
                        if (hasHeatSetpoint) {
                            if (offset + 2 > payload.length) return;
                            heatSetpoint = payload.readInt16LE(offset);
                            offset += 2;
                        }
                        if (hasCoolSetpoint) {
                            if (offset + 2 > payload.length) return;
                            offset += 2;
                        }

                        transitions.push({transitionTime, heatSetpoint});
                    }

                    const schedule = formatSonoffTrvzbtScheduleTransitions(transitions);
                    logger.info(
                        `TP-WGZBA parsed scheduleGroup read response group=${toSonoffTpWgzbaSchedulePublicGroup(scheduleNum)} dayofweek=0x${dayofweek.toString(16).padStart(2, "0")} mode=0x${mode.toString(16).padStart(2, "0")} transitions=${JSON.stringify(transitions)} schedule=${schedule}`,
                        NS,
                    );
                    if (!shouldMirrorSonoffTpWgzbaSelectedSchedule(scheduleNum, meta, msg.endpoint, msg.device)) return;

                    cacheSonoffTpWgzbaScheduleSelectedNum(scheduleNum, msg.endpoint, msg.device);
                    const result: KeyValueAny = {[selectedGroupKey]: toSonoffTpWgzbaSchedulePublicGroup(scheduleNum)};
                    for (const day of getSonoffTrvzbtScheduleDayNames(dayofweek)) {
                        result[`weekly_schedule_${day}`] = schedule;
                    }
                    return result;
                },
            } satisfies Fz.Converter<typeof clusterName, SonoffTpWgzba, ["raw"]>,
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: [activeGroupKey],
                convertSet: async (entity, key, value, meta) => {
                    const publicGroup = assertSonoffTpWgzbaSchedulePublicGroup(value, key);
                    const scheduleNum = toSonoffTpWgzbaScheduleInternalGroup(publicGroup);
                    const endpoint = "read" in entity && typeof entity.read === "function" ? (entity as Zh.Endpoint) : undefined;

                    cacheSonoffTpWgzbaScheduleActiveNum(scheduleNum, endpoint, meta.device);
                    await entity.write<typeof clusterName, SonoffTpWgzba>(clusterName, {weeklyScheduleActiveNum: scheduleNum}, undefined);

                    return {state: {[key]: publicGroup}};
                },
                convertGet: async (entity) => {
                    await entity.read<typeof clusterName, SonoffTpWgzba>(clusterName, ["weeklyScheduleActiveNum"]);
                },
            },
            {
                key: [selectedGroupKey],
                convertSet: async (entity, key, value, meta) => {
                    const publicGroup = assertSonoffTpWgzbaSchedulePublicGroup(value, key);
                    const scheduleNum = toSonoffTpWgzbaScheduleInternalGroup(publicGroup);
                    const endpoint = "read" in entity && typeof entity.read === "function" ? (entity as Zh.Endpoint) : undefined;
                    cacheSonoffTpWgzbaScheduleSelectedNum(scheduleNum, endpoint, meta.device);

                    const message = meta.message as Record<string, unknown> | null;
                    if (scheduleKeysFromMessage(message).length === 0) {
                        await sendSonoffTpWgzbaScheduleReadCommand(entity, scheduleNum, "read selected group");
                    }

                    return {state: {[key]: publicGroup}};
                },
                convertGet: async (entity, key, meta) => {
                    const endpoint = "read" in entity && typeof entity.read === "function" ? (entity as Zh.Endpoint) : undefined;
                    await sendSonoffTpWgzbaScheduleReadCommand(
                        entity,
                        getSonoffTpWgzbaScheduleSelectedNum(endpoint, meta.device),
                        "read selected group",
                    );
                },
            },
            {
                key: sonoffTrvzbtScheduleDays.map((day) => `weekly_schedule_${day}`),
                convertSet: async (entity, key, value, meta) => {
                    utils.assertString(value, key);
                    const message = meta.message as Record<string, unknown> | null;
                    const scheduleNum = getSonoffTpWgzbaScheduleNumFromMessage(entity, meta.device, message);
                    const scheduleKeys = scheduleKeysFromMessage(message);

                    if (scheduleKeys.length <= 1) {
                        const dayName = key.replace("weekly_schedule_", "") as SonoffTrvzbtScheduleDayName;
                        const parsed = parseSonoffTrvzbtScheduleString(value, dayName);
                        await sendScheduleCommand(entity, scheduleNum, 1 << getSonoffTrvzbtDayBit(dayName), parsed.transitions);
                        return {state: {[key]: value, [selectedGroupKey]: toSonoffTpWgzbaSchedulePublicGroup(scheduleNum)}};
                    }

                    const scheduleGroups = new Map<string, SonoffTrvzbtScheduleDayName[]>();
                    for (const scheduleKey of scheduleKeys) {
                        const dayName = scheduleKey.replace("weekly_schedule_", "") as SonoffTrvzbtScheduleDayName;
                        const schedule = message[scheduleKey] as string;
                        utils.assertString(schedule, scheduleKey);
                        scheduleGroups.set(schedule, [...(scheduleGroups.get(schedule) ?? []), dayName]);
                    }

                    const stateUpdates: Record<string, string> = {[selectedGroupKey]: toSonoffTpWgzbaSchedulePublicGroup(scheduleNum)};
                    for (const [schedule, daysWithSchedule] of scheduleGroups) {
                        const parsed = parseSonoffTrvzbtScheduleString(schedule, daysWithSchedule.join(", "));
                        let dayofweek = 0;
                        for (const dayName of daysWithSchedule) {
                            dayofweek |= 1 << getSonoffTrvzbtDayBit(dayName);
                            stateUpdates[`weekly_schedule_${dayName}`] = schedule;
                        }
                        await sendScheduleCommand(entity, scheduleNum, dayofweek, parsed.transitions);
                    }

                    return {state: stateUpdates};
                },
                convertGet: async (entity, key, meta) => {
                    const endpoint = "read" in entity && typeof entity.read === "function" ? (entity as Zh.Endpoint) : undefined;
                    await sendSonoffTpWgzbaScheduleReadCommand(entity, getSonoffTpWgzbaScheduleSelectedNum(endpoint, meta.device), "send read");
                },
            },
        ];

        return {exposes, fromZigbee, toZigbee, isModernExtend: true};
    },
    tpWgzbaReadScheduleOnConfigure: (): ModernExtend => {
        const configure: Configure[] = [
            async (device) => {
                const endpoint = device.getEndpoint(1);
                if (!endpoint) return;

                const activeScheduleGroupId = await readSonoffTpWgzbaScheduleActiveNum(endpoint, device, "configure");
                await sendSonoffTpWgzbaScheduleReadCommand(endpoint, activeScheduleGroupId, "configure read");
            },
        ];

        return {configure, isModernExtend: true};
    },
    remoteTemperatureSources: (sourceCount: number): ModernExtend => {
        const clusterName = "customSonoffTrvzbt";
        const temperatureScale = 100;
        const {min: minTemperature, max: maxTemperature, step: temperatureStep} = sonoffTpWgzbaExternalTemperatureInputRange;
        const sensorStates = {unbound: 0x00, online: 0x01, offline: 0x02, restored: 0x03} as const;
        const slots: {temperatureKey: string; stateKey: string; sensorId: number}[] = [];
        for (let sensorId = 1; sensorId <= sourceCount; sensorId++) {
            const temperatureKey = `external_temperature_input_${sensorId}`;
            const stateKey = `${temperatureKey}_state`;
            slots.push({temperatureKey, stateKey, sensorId});
        }
        const exposes = slots.flatMap(({temperatureKey, stateKey, sensorId}) => [
            e
                .numeric(temperatureKey, ea.ALL)
                .withLabel(`External temperature input ${sensorId}`)
                .withDescription(
                    "The value of an external temperature sensor. Note: synchronisation of this value with the external temperature sensor needs to happen outside of Zigbee2MQTT.",
                )
                .withCategory("config")
                .withUnit("°C")
                .withValueMin(minTemperature)
                .withValueMax(maxTemperature)
                .withValueStep(temperatureStep),
            e
                .enum(stateKey, ea.ALL, Object.keys(sensorStates))
                .withLabel(`External temperature input ${sensorId} state`)
                .withDescription(
                    "Select the temperature source state used for control. " +
                        "unbound: The external sensor is not bound. " +
                        "online: Uses the external temperature sensor. " +
                        "offline: The external sensor is offline. " +
                        "restored: The external sensor has reconnected.",
                )
                .withCategory("config"),
        ]);

        const fromZigbee: Fz.Converter<typeof clusterName, SonoffTrvzbt, ["attributeReport", "readResponse"]>[] = [
            {
                cluster: clusterName,
                type: ["attributeReport", "readResponse"],
                convert: (model, msg) => {
                    const elements = zclArrayValueToBytes(msg.data.remoteAttributeLinkage);
                    if (!elements || elements.length < 3 || elements[1] !== 0x01 || elements[2] !== 0x00) {
                        return;
                    }

                    const data = Buffer.from(elements);
                    const updates: Record<string, number | string | null> = {};
                    let offset = 3;
                    for (let index = 0; index < data[0]; index++) {
                        if (offset + 2 > data.length) {
                            return;
                        }
                        const type = data[offset];
                        const start = offset + 2;
                        const end = start + data[offset + 1];
                        if (end > data.length) {
                            return;
                        }
                        offset = end;
                        if (type !== 0x03) {
                            continue;
                        }
                        if (start === end) {
                            return;
                        }

                        let itemOffset = start + 1;
                        for (let sensorIndex = 0; sensorIndex < data[start]; sensorIndex++) {
                            const valueOffset = itemOffset + 4;
                            if (valueOffset > end) {
                                return;
                            }
                            const sensorType = data[itemOffset];
                            const slot = slots[data[itemOffset + 1] - 1];
                            const sensorState = data[itemOffset + 2];
                            const valueLength = data[itemOffset + 3];
                            itemOffset = valueOffset + valueLength;
                            if (itemOffset > end) {
                                return;
                            }
                            if (sensorType !== 0x00 || !slot) {
                                continue;
                            }
                            if (sensorState > 0x03 || (valueLength !== 0 && valueLength !== 2)) {
                                return;
                            }

                            // A report can update a subset of the slots.
                            updates[slot.stateKey] = utils.getFromLookupByValue(sensorState, sensorStates);
                            if (sensorState === sensorStates.unbound || sensorState === sensorStates.offline) {
                                updates[slot.temperatureKey] = null;
                            } else if (valueLength === 2) {
                                updates[slot.temperatureKey] = data.readInt16LE(valueOffset) / temperatureScale;
                            }
                        }
                        if (itemOffset !== end) {
                            return;
                        }
                    }
                    if (offset === data.length && Object.keys(updates).length > 0) {
                        return updates;
                    }
                },
            },
        ];

        const toZigbee: Tz.Converter[] = slots.map(({temperatureKey, stateKey, sensorId}) => ({
            key: [temperatureKey, stateKey],
            convertSet: async (entity, key, value, meta) => {
                // Z2M calls this converter once per slot, using either key from the message.
                const temperature = (key === temperatureKey ? value : meta?.message?.[temperatureKey]) as number | null | undefined;
                const requestedState = key === stateKey ? value : meta?.message?.[stateKey];
                const defaultState = temperature === null ? "unbound" : "online";
                const state = requestedState === undefined ? defaultState : requestedState;
                const sensorState = sensorStates[state as keyof typeof sensorStates];

                const clearsTemperature = sensorState === sensorStates.unbound || sensorState === sensorStates.offline;
                if (!clearsTemperature && temperature === null) {
                    logger.error(`Invalid ${temperatureKey}: null requires an unbound or offline state`, NS);
                    return;
                }

                // One temperature sensor item per write, with its fixed slot ID.
                const item = [0x00, sensorId, sensorState, 0x00];
                const updatedState: Record<string, number | string | null> = {[stateKey]: utils.getFromLookupByValue(sensorState, sensorStates)};
                if (clearsTemperature) {
                    updatedState[temperatureKey] = null;
                } else if (temperature !== undefined) {
                    const encoded = Buffer.alloc(2);
                    const rawTemperature = Math.round(temperature * temperatureScale);
                    encoded.writeInt16LE(rawTemperature);
                    item[3] = encoded.length;
                    item.push(...encoded);
                    updatedState[temperatureKey] = rawTemperature / temperatureScale;
                }
                const elements = [0x01, 0x01, 0x00, 0x03, 1 + item.length, 0x01, ...item];
                await entity.write(clusterName, {
                    [0x601e]: {
                        type: Zcl.DataType.ARRAY,
                        value: {elementType: Zcl.DataType.UINT8, elements},
                    },
                });
                return {state: updatedState};
            },
            convertGet: async (entity) => {
                await entity.read<typeof clusterName, SonoffTrvzbt>(clusterName, ["remoteAttributeLinkage"]);
            },
        }));

        return {exposes, fromZigbee, toZigbee, isModernExtend: true};
    },
    remoteTemperatureSource: (clusterName: "customSonoffTpWgzba" | "customSonoffTrvzbt"): ModernExtend => {
        const temperatureSensorSelectKey = "temperature_sensor_select";
        const externalTemperatureInputKey = "external_temperature_input";
        const exposes = [
            e
                .enum(temperatureSensorSelectKey, ea.ALL, sonoffTpWgzbaTemperatureSensorSelectValues)
                .withLabel("Temperature sensor")
                .withDescription(
                    "Select the temperature source used for control." +
                        "local_temperature: Uses the built-in sensor." +
                        "remote_temperature: Uses the external temperature sensor." +
                        "remote_source_offline: The external sensor is offline, so the device automatically uses the built-in sensor." +
                        "When the external sensor reconnects, the device reports 0x03 and switches back to the external temperature sensor.",
                ),
            e
                .numeric(externalTemperatureInputKey, ea.ALL)
                .withLabel("External temperature")
                .withValueMin(sonoffTpWgzbaExternalTemperatureInputRange.min)
                .withValueMax(sonoffTpWgzbaExternalTemperatureInputRange.max)
                .withValueStep(sonoffTpWgzbaExternalTemperatureInputRange.step)
                .withUnit("°C")
                .withCategory("config")
                .withDescription(
                    "The value of an external temperature sensor. Note: synchronisation of this value with the external temperature sensor needs to happen outside of Zigbee2MQTT.",
                ),
        ];

        const writeRemoteAttributeLinkage = async (
            entity: Zh.Endpoint | Zh.Group,
            temperatureSensorSelect: SonoffTemperatureSensorSelect,
            externalTemperatureInput: number,
        ): Promise<void> => {
            const payload = buildSonoffTpWgzbaRemoteAttributeLinkage(
                sonoffTemperatureSensorSelectLookup[temperatureSensorSelect],
                sonoffTpWgzbaExternalTemperatureInputToRaw(externalTemperatureInput),
            );
            await entity.write(
                clusterName,
                {
                    [0x601e]: {
                        value: {
                            elementType: Zcl.DataType.UINT8,
                            elements: payload,
                        },
                        type: Zcl.DataType.ARRAY,
                    },
                },
                undefined,
            );
        };

        const fromZigbee: Fz.Converter<typeof clusterName, SonoffTpWgzba | SonoffTrvzbt, ["attributeReport", "readResponse"]>[] = [
            {
                cluster: clusterName,
                type: ["attributeReport", "readResponse"],
                convert: (model, msg) => {
                    if (msg.data.remoteAttributeLinkage === undefined) return;

                    return parseSonoffTpWgzbaRemoteAttributeLinkage(msg.data.remoteAttributeLinkage);
                },
            },
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: [temperatureSensorSelectKey, externalTemperatureInputKey],
                convertSet: async (entity, key, value, meta) => {
                    const state = meta.state ?? {};
                    const cachedExternalTemperatureInput = state[externalTemperatureInputKey];
                    const cachedTemperatureSensorSelect = state[temperatureSensorSelectKey];
                    let temperatureSensorSelect =
                        cachedTemperatureSensorSelect === undefined
                            ? sonoffTpWgzbaDefaultTemperatureSensorSelect
                            : assertSonoffTemperatureSensorSelect(cachedTemperatureSensorSelect, temperatureSensorSelectKey);
                    let externalTemperatureInput = isSonoffTpWgzbaExternalTemperatureInput(cachedExternalTemperatureInput)
                        ? cachedExternalTemperatureInput
                        : undefined;

                    if (key === externalTemperatureInputKey) {
                        externalTemperatureInput = assertSonoffTpWgzbaExternalTemperatureInput(value, key);
                    } else if (key === temperatureSensorSelectKey) {
                        temperatureSensorSelect = assertSonoffTemperatureSensorSelect(value, key);
                        if (externalTemperatureInput === undefined) {
                            if (temperatureSensorSelect !== "local_temperature") {
                                throw new Error(
                                    `Invalid ${key}: external_temperature_input must be set before a non-local temperature_sensor_select`,
                                );
                            }
                            externalTemperatureInput = 0;
                        }
                    } else {
                        throw new Error(`Unsupported TP-WGZBA remote temperature source key: ${key}`);
                    }

                    await writeRemoteAttributeLinkage(entity, temperatureSensorSelect, externalTemperatureInput);

                    return {state: {[key]: value}};
                },
                convertGet: async (entity) => {
                    await entity.read<typeof clusterName, SonoffTpWgzba | SonoffTrvzbt>(clusterName, ["remoteAttributeLinkage"]);
                },
            },
        ];

        return {exposes, fromZigbee, toZigbee, isModernExtend: true};
    },
    remoteSensorData: (): ModernExtend => {
        const clusterName = "customClusterEwelink";
        const ATTR_ID = 0x601e;

        const STATE_CODE: Record<string, number> = {enable: 0x01, disable: 0x00};

        const buildItem = (sensorType: number, sensorState: number, valueLen: number, writeFn?: (buf: Buffer, offset: number) => void): Buffer => {
            const item = Buffer.alloc(4 + valueLen);
            item[0] = sensorType;
            item[1] = 0x00; // SensorId (default 0)
            item[2] = sensorState;
            item[3] = valueLen;
            if (valueLen > 0 && writeFn) writeFn(item, 4);
            return item;
        };

        const writePayload = async (entity: Zh.Endpoint | Zh.Group, items: Buffer[], meta: Tz.Meta) => {
            const totalItemBytes = items.reduce((sum, item) => sum + item.length, 0);
            const L = 1 + totalItemBytes;
            const header = [0x01, 0x01, 0x00, 0x03, L, items.length];
            const payload = [...header, ...items.flatMap((item) => Array.from(item))];
            await entity.write(
                clusterName,
                {[ATTR_ID]: {value: {elementType: Zcl.DataType.UINT8, elements: payload}, type: Zcl.DataType.ARRAY}},
                utils.getOptions(meta.mapped, entity),
            );
        };

        const isOnline = (meta: Tz.Meta): boolean => meta.state.remote_sensors_state !== "disable";

        const exposes = [
            e
                .enum("remote_sensors_state", ea.STATE_SET, ["enable", "disable"])
                .withDescription(
                    "The remote temperature‑humidity source shares the same display area with the date. When the remote temperature‑humidity source is enabled, the date will no longer be shown. Note: wake up the device by pressing the button on the back before changing this value.",
                )
                .withCategory("config"),
            e
                .numeric("remote_temperature", ea.STATE_SET)
                .withValueMin(-50)
                .withValueMax(60)
                .withUnit("°C")
                .withValueStep(0.1)
                .withDescription(
                    "Remote temperature value displayed on the E-ink screen. Note: Wake up the device by pressing the button on the back before changing this value. The configurable range is -50°C to 60°C. Please ensure the selected value is within the remote sensor's recommended operating temperature range.",
                )
                .withCategory("config"),
            e
                .numeric("remote_humidity", ea.STATE_SET)
                .withValueMin(1)
                .withValueMax(99)
                .withUnit("%")
                .withDescription(
                    "Remote humidity value displayed on the E-ink screen. Note: wake up the device by pressing the button on the back before changing this value.",
                )
                .withCategory("config"),
            e
                .numeric("remote_pressure", ea.STATE_SET)
                .withValueMin(700)
                .withValueMax(1100)
                .withUnit("hPa")
                .withValueStep(0.1)
                .withDescription(
                    "Remote atmospheric pressure value displayed on the E-ink screen. Note: wake up the device by pressing the button on the back before changing this value.",
                )
                .withCategory("config"),
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: ["remote_temperature"],
                convertSet: async (entity, key, value, meta) => {
                    if (!isOnline(meta)) {
                        return {state: {remote_temperature: value}};
                    }
                    const scaled = Math.round((value as number) * 100);
                    await writePayload(entity, [buildItem(0x00, 0x01, 2, (buf, offset) => buf.writeInt16LE(scaled, offset))], meta);
                    return {state: {remote_temperature: value}};
                },
            },
            {
                key: ["remote_humidity"],
                convertSet: async (entity, key, value, meta) => {
                    if (!isOnline(meta)) {
                        return {state: {remote_humidity: value}};
                    }
                    const scaled = Math.round((value as number) * 100);
                    await writePayload(entity, [buildItem(0x01, 0x01, 2, (buf, offset) => buf.writeUInt16LE(scaled, offset))], meta);
                    return {state: {remote_humidity: value}};
                },
            },
            {
                key: ["remote_pressure"],
                convertSet: async (entity, key, value, meta) => {
                    if (!isOnline(meta)) {
                        return {state: {remote_pressure: value}};
                    }
                    const scaled = Math.round((value as number) * 100);
                    await writePayload(entity, [buildItem(0x02, 0x01, 4, (buf, offset) => buf.writeInt32LE(scaled, offset))], meta);
                    return {state: {remote_pressure: value}};
                },
            },
            {
                key: ["remote_sensors_state"],
                convertSet: async (entity, key, value, meta) => {
                    if (value === "enable") {
                        return {state: {remote_sensors_state: value}};
                    }
                    const stateCode = STATE_CODE[value as string] ?? 0x01;
                    await writePayload(
                        entity,
                        [0x00, 0x01, 0x02].map((type) => buildItem(type, stateCode, 0)),
                        meta,
                    );
                    return {state: {remote_sensors_state: value}};
                },
            },
        ];

        return {exposes, fromZigbee: [], toZigbee, isModernExtend: true};
    },
    getCurrentWeatherInfo02UL: (): ModernExtend => {
        const clusterName = "customClusterEwelink";
        const commandId = 0x14;
        const replyCommandName = "getCurrentWeatherInfoReply";
        const weatherKey = "weather";
        const setCoordinatesKey = "periodic_weather_updates";
        const DEFAULT_LONGITUDE_MICRO = 114057900;
        const DEFAULT_LATITUDE_MICRO = 22543100;
        const WEATHER_TO_VALUE: Record<string, number> = {
            sunny: 0x00,
            partly_cloudy: 0x01,
            overcast: 0x02,
            rain: 0x03,
            snow: 0x04,
            windy: 0x05,
        };

        const setCoordinatesExpose = e
            .enum(setCoordinatesKey, ea.SET, ["enable"])
            .withCategory("config")
            .withDescription(
                "Enable weather updates every 4 hours. Note: This feature does not fetch weather data. A Blueprint or custom external converter is required to provide weather information. After enabling, press the device button to save the setting.",
            );

        const weatherExpose = e
            .enum(weatherKey, ea.STATE_SET, Object.keys(WEATHER_TO_VALUE))
            .withCategory("config")
            .withDescription(
                "Manually select a weather icon to display on the E-Ink screen. The display updates immediately if the device is awake. Otherwise, the selected weather will be saved and applied at the next weather update (if Weather Updates is enabled).",
            );

        const toZigbee: Tz.Converter[] = [
            {
                key: [setCoordinatesKey],
                convertSet: async (entity, key, value, meta) => {
                    await entity.write<"customClusterEwelink", SonoffSnzb02ul>(
                        clusterName,
                        {longitude: DEFAULT_LONGITUDE_MICRO, latitude: DEFAULT_LATITUDE_MICRO},
                        utils.getOptions(meta.mapped, entity),
                    );
                },
            },
            {
                key: [weatherKey],
                convertSet: (entity, key, value) => {
                    utils.assertString(value, key);

                    if ("commandResponse" in entity) {
                        entity
                            .commandResponse<typeof clusterName, typeof replyCommandName, SonoffSnzb02ul>(
                                clusterName,
                                replyCommandName,
                                {data: [0x00, 0x01, WEATHER_TO_VALUE[value]]},
                                {
                                    direction: Zcl.Direction.CLIENT_TO_SERVER,
                                    disableDefaultResponse: true,
                                    manufacturerCode: Zcl.ManufacturerCode.SHENZHEN_COOLKIT_TECHNOLOGY_CO_LTD,
                                },
                            )
                            .catch((): void => undefined);
                    }
                    return {state: {[weatherKey]: value}};
                },
            },
        ];

        const fromZigbee: Fz.Converter<typeof clusterName, SonoffSnzb02ul, ["raw"]>[] = [
            {
                cluster: clusterName,
                type: ["raw"],
                convert: async (model, msg, publish, options, meta) => {
                    if (!(msg.data instanceof Buffer)) return;

                    const parsedRawCommand = parseSWVZFRawZclCommand(msg.data);
                    if (!parsedRawCommand || parsedRawCommand.commandId !== commandId) return;

                    const payload = parsedRawCommand.payload;
                    if (payload.length !== 9) {
                        logger.warning(`getCurrentWeatherInfo02UL: invalid payload length=${payload.length}`, NS);
                        return;
                    }

                    const type = payload.readUInt8(0);
                    if (type !== 0x00) {
                        logger.warning(`getCurrentWeatherInfo02UL: unsupported device type=${type}`, NS);
                        return;
                    }

                    const selectedWeather = meta.state?.[weatherKey];
                    const weatherValue = typeof selectedWeather === "string" ? WEATHER_TO_VALUE[selectedWeather] : undefined;
                    if (weatherValue === undefined) {
                        logger.warning(
                            `getCurrentWeatherInfo02UL: no weather selected (weather=${JSON.stringify(selectedWeather)}), falling back to sunny`,
                            NS,
                        );
                    }

                    const requestTransactionSequenceNumber = msg.meta.zclTransactionSequenceNumber;
                    const requestDirection = msg.meta.frameControl?.direction ?? Zcl.Direction.SERVER_TO_CLIENT;
                    const responseDirection =
                        requestDirection === Zcl.Direction.CLIENT_TO_SERVER ? Zcl.Direction.SERVER_TO_CLIENT : Zcl.Direction.CLIENT_TO_SERVER;

                    await msg.endpoint.commandResponse<typeof clusterName, typeof replyCommandName, SonoffSnzb02ul>(
                        clusterName,
                        replyCommandName,
                        {data: [type, 0x01, weatherValue ?? 0x00]},
                        {
                            disableDefaultResponse: true,
                            direction: responseDirection,
                            manufacturerCode: Zcl.ManufacturerCode.SHENZHEN_COOLKIT_TECHNOLOGY_CO_LTD,
                        },
                        requestTransactionSequenceNumber,
                    );
                    logger.info(
                        `getCurrentWeatherInfo02UL: response sent type=${type} weather=${JSON.stringify(selectedWeather)} weatherValue=${weatherValue ?? 0x00}`,
                        NS,
                    );
                },
            },
        ];

        return {exposes: [setCoordinatesExpose, weatherExpose], fromZigbee, toZigbee, isModernExtend: true};
    },
    tpWgzbaTemperatureHysteresis: (): ModernExtend => {
        const clusterName = "customSonoffTpWgzba";
        const lowKey = "hysteresis_low";
        const highKey = "hysteresis_high";
        const exposes = [
            e
                .numeric(lowKey, ea.ALL)
                .withCategory("config")
                .withLabel("Minimum heating start threshold")
                .withUnit("°C")
                .withValueMin(sonoffTpWgzbaHysteresisLowRange.min)
                .withValueMax(sonoffTpWgzbaHysteresisLowRange.max)
                .withValueStep(sonoffTpWgzbaHysteresisLowRange.step)
                .withDescription("Heating starts when the room temperature falls below the target temperature plus this offset."),
            e
                .numeric(highKey, ea.ALL)
                .withCategory("config")
                .withLabel("Maximum heating stop threshold")
                .withUnit("°C")
                .withValueMin(sonoffTpWgzbaHysteresisHighRange.min)
                .withValueMax(sonoffTpWgzbaHysteresisHighRange.max)
                .withValueStep(sonoffTpWgzbaHysteresisHighRange.step)
                .withDescription("Heating stops when the room temperature rises above the target temperature plus this offset."),
        ];

        const fromZigbee: Fz.Converter<typeof clusterName, SonoffTpWgzba, ["attributeReport", "readResponse"]>[] = [
            {
                cluster: clusterName,
                type: ["attributeReport", "readResponse"],
                convert: (model, msg) => {
                    const value = msg.data.temperatureControlThreshold;
                    if (value === undefined) return;
                    const low = getSonoffStructNumber(value, 0, Zcl.DataType.INT16);
                    const high = getSonoffStructNumber(value, 1, Zcl.DataType.INT16);
                    if (low === undefined || high === undefined) return;

                    return {[lowKey]: low / 100, [highKey]: high / 100};
                },
            },
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: [lowKey, highKey],
                convertSet: async (entity, key, value, meta) => {
                    utils.assertNumber(value, key);
                    const currentLow = typeof meta.state[lowKey] === "number" ? meta.state[lowKey] : sonoffTpWgzbaHysteresisLowDefault;
                    const currentHigh = typeof meta.state[highKey] === "number" ? meta.state[highKey] : sonoffTpWgzbaHysteresisHighDefault;
                    const low = key === lowKey ? value : currentLow;
                    const high = key === highKey ? value : currentHigh;
                    await entity.write<typeof clusterName, SonoffTpWgzba>(clusterName, {
                        temperatureControlThreshold: buildSonoffStruct(Zcl.DataType.INT16, [Math.round(low * 100), Math.round(high * 100)]),
                    });
                    return {state: {[lowKey]: low, [highKey]: high}};
                },
                convertGet: async (entity) => {
                    await entity.read<typeof clusterName, SonoffTpWgzba>(clusterName, ["temperatureControlThreshold"]);
                },
            },
        ];

        return {exposes, fromZigbee, toZigbee, isModernExtend: true};
    },
    tpWgzbaAntiStuck: (): ModernExtend => {
        const clusterName = "customSonoffTpWgzba";
        const dayKey = "anti_stuck_day";
        const timeKey = "anti_stuck_time";
        const durationKey = "anti_stuck_duration";
        const scheduleKeys = [dayKey, timeKey, durationKey];
        const days = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
        const minDuration = 1;
        const maxDuration = 30;
        const antiStuckSwitch = m.binary<typeof clusterName, SonoffTpWgzba>({
            name: "anti_stuck",
            label: "Valve anti-sticking",
            cluster: clusterName,
            attribute: "antiStuckEnable",
            entityCategory: "config",
            description:
                "Helps prevent the valve from sticking after long periods of inactivity. When enabled, the thermostat turns on its 3 A powered relay output once a week for the set duration. Use this feature only if a thermal actuator is connected to this output.",
            valueOn: ["ON", 0x01],
            valueOff: ["OFF", 0x00],
        });
        const scheduleExposes = [
            e
                .enum(dayKey, ea.ALL, days)
                .withLabel("Valve anti-sticking day")
                .withCategory("config")
                .withDescription("Choose the day of the week for the cycle."),
            e
                .text(timeKey, ea.ALL)
                .withLabel("Valve anti-sticking start time")
                .withCategory("config")
                .withDescription("Set the start time in 24-hour format (HH:mm)."),
            e
                .numeric(durationKey, ea.ALL)
                .withLabel("Valve anti-sticking duration")
                .withCategory("config")
                .withValueMin(minDuration)
                .withValueMax(maxDuration)
                .withValueStep(1)
                .withUnit("min")
                .withDescription("Set how long the relay output stays on, in minutes."),
        ];
        const scheduleState = (day: string, time: string, duration: number): KeyValueAny => ({
            [dayKey]: day,
            [timeKey]: time,
            [durationKey]: duration,
        });
        const fromZigbee: Fz.Converter<typeof clusterName, SonoffTpWgzba, ["attributeReport", "readResponse"]>[] = [
            {
                cluster: clusterName,
                type: ["attributeReport", "readResponse"],
                convert: (model, msg) => {
                    const schedule = msg.data.antiStuckSchedule;
                    if (schedule === undefined) {
                        return;
                    }
                    const dayIndex = getSonoffStructNumber(schedule, 0, Zcl.DataType.UINT8);
                    const startMinutes = getSonoffStructNumber(schedule, 1, Zcl.DataType.UINT16);
                    const duration = getSonoffStructNumber(schedule, 2, Zcl.DataType.UINT8);
                    const day = days[dayIndex];
                    if (day === undefined || startMinutes === undefined || duration === undefined) {
                        return;
                    }
                    return scheduleState(day, formatSonoffTpWgzbaTimeValue(startMinutes), duration);
                },
            },
        ];
        const toZigbee: Tz.Converter[] = [
            {
                key: scheduleKeys,
                convertSet: async (entity, key, value, meta) => {
                    const update = {[key]: value};
                    const settings = {...meta.state, ...update};
                    const day = settings[dayKey] as string | undefined;
                    const time = settings[timeKey] as string | undefined;
                    const duration = settings[durationKey] as number | undefined;
                    const startMinutes = time === undefined ? undefined : parseSonoffTpWgzbaTimeValue(time, timeKey);

                    // The device accepts a complete schedule. Cache individual edits until all fields are set.
                    const scheduleIsIncomplete = day === undefined || startMinutes === undefined || duration === undefined;
                    if (scheduleIsIncomplete) {
                        return {state: update};
                    }
                    const dayIndex = days.indexOf(day);
                    const antiStuckSchedule: SonoffStructValue = [
                        {elmType: Zcl.DataType.UINT8, elmVal: dayIndex},
                        {elmType: Zcl.DataType.UINT16, elmVal: startMinutes},
                        {elmType: Zcl.DataType.UINT8, elmVal: duration},
                    ];
                    await entity.write<typeof clusterName, SonoffTpWgzba>(clusterName, {antiStuckSchedule});
                    return {state: scheduleState(day, time, duration)};
                },
                convertGet: async (entity) => {
                    await entity.read<typeof clusterName, SonoffTpWgzba>(clusterName, ["antiStuckSchedule"]);
                },
            },
        ];
        return {
            exposes: [...antiStuckSwitch.exposes, ...scheduleExposes],
            fromZigbee: [...antiStuckSwitch.fromZigbee, ...fromZigbee],
            toZigbee: [...antiStuckSwitch.toZigbee, ...toZigbee],
            isModernExtend: true,
        };
    },
    tpWgzbaTimePeriod: (
        clusterName: "customSonoffTpWgzba" | "customSonoffTrvzbt",
        key: "radar_do_not_disturb_period" | "night_mode_period",
        attribute: "radarDoNotDisturbPeriod" | "screenNightModePeriod",
        description: string,
    ): ModernExtend => {
        const exposes = [e.text(key, ea.ALL).withCategory("config").withDescription(`${description} Format: HH:mm-HH:mm, e.g. 00:00-06:00.`)];
        const fromZigbee: Fz.Converter<typeof clusterName, SonoffTpWgzba, ["attributeReport", "readResponse"]>[] = [
            {
                cluster: clusterName,
                type: ["attributeReport", "readResponse"],
                convert: (model, msg) => {
                    const value = msg.data[attribute];
                    if (value === undefined) return;
                    const start = getSonoffStructNumber(value, 0, Zcl.DataType.UINT16);
                    const end = getSonoffStructNumber(value, 1, Zcl.DataType.UINT16);
                    if (start === undefined || end === undefined) return;

                    return {[key]: `${formatSonoffTpWgzbaTimeValue(start)}-${formatSonoffTpWgzbaTimeValue(end)}`};
                },
            },
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: [key],
                convertSet: async (entity, key, value) => {
                    const [start, end] = parseSonoffTpWgzbaTimePeriod(value, key);
                    const period = buildSonoffStruct(Zcl.DataType.UINT16, [start, end]);
                    const payload = attribute === "radarDoNotDisturbPeriod" ? {radarDoNotDisturbPeriod: period} : {screenNightModePeriod: period};
                    await entity.write<typeof clusterName, SonoffTpWgzba>(clusterName, payload);
                    return {state: {[key]: value}};
                },
                convertGet: async (entity) => {
                    await entity.read<typeof clusterName, SonoffTpWgzba>(clusterName, [attribute]);
                },
            },
        ];

        return {exposes, fromZigbee, toZigbee, isModernExtend: true};
    },
    tpWgzbaRelayOutput: (): ModernExtend => {
        const clusterName = "customSonoffTpWgzba";
        const underfloorKey = "hydronic_underfloor_heating_relay_output";
        const boilerKey = "boiler_dry_contact_output";
        const relayOutputKeys = Object.keys(sonoffTpWgzbaRelayOutputLookup);
        const relayOutputValueForBit = (bit: number): string => {
            const key = utils.getFromLookupByValue(bit, sonoffTpWgzbaRelayOutputLookup);
            return key ?? "normally_open_no";
        };
        const exposes = [
            e
                .enum(underfloorKey, ea.ALL, relayOutputKeys)
                .withCategory("config")
                .withDescription(
                    "Select how the 3 A relay operates. Normally open (NO): The output is powered during heating and unpowered when heating stops. Normally closed (NC): The output is unpowered during heating and powered when heating stops.",
                ),
            e
                .enum(boilerKey, ea.ALL, relayOutputKeys)
                .withCategory("config")
                .withDescription(
                    "Select how the boiler dry-contact relay operates. Normally open (NO): The contact closes during heating and opens when heating stops. Normally closed (NC): The contact opens during heating and closes when heating stops.",
                ),
        ];

        const fromZigbee: Fz.Converter<typeof clusterName, SonoffTpWgzba, ["attributeReport", "readResponse"]>[] = [
            {
                cluster: clusterName,
                type: ["attributeReport", "readResponse"],
                convert: (model, msg) => {
                    if (msg.data.relayOutputType === undefined) return;
                    utils.assertNumber(msg.data.relayOutputType);
                    return {
                        [underfloorKey]: relayOutputValueForBit(msg.data.relayOutputType & 0x01),
                        [boilerKey]: relayOutputValueForBit((msg.data.relayOutputType >> 1) & 0x01),
                    };
                },
            },
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: [underfloorKey, boilerKey],
                convertSet: async (entity, key, value, meta) => {
                    const selectedBit = getSonoffTpWgzbaOutputBit(value, key);
                    const currentUnderfloorBit = getSonoffTpWgzbaOutputBit(meta.state?.[underfloorKey], underfloorKey) ?? 0;
                    const currentBoilerBit = getSonoffTpWgzbaOutputBit(meta.state?.[boilerKey], boilerKey) ?? 0;
                    const underfloorBit = key === underfloorKey ? selectedBit : currentUnderfloorBit;
                    const boilerBit = key === boilerKey ? selectedBit : currentBoilerBit;
                    const relayOutputType = (underfloorBit ?? 0) | ((boilerBit ?? 0) << 1);

                    await entity.write<typeof clusterName, SonoffTpWgzba>(clusterName, {relayOutputType}, undefined);
                    return {state: {[key]: value}};
                },
                convertGet: async (entity) => {
                    await entity.read<typeof clusterName, SonoffTpWgzba>(clusterName, ["relayOutputType"]);
                },
            },
        ];

        return {exposes, fromZigbee, toZigbee, isModernExtend: true};
    },
    tpWgzbaTemporaryMode: (): ModernExtend => {
        const clusterName = "customSonoffTpWgzba";
        const commandName = "setTemporaryMode";
        const modeKey = "temporary_mode_mode";
        const durationKey = "temporary_mode_duration";
        const targetTemperatureKey = "temporary_mode_target_temperature";
        const exposes = [
            e
                .enum(modeKey, ea.ALL, [...sonoffTemporaryModeValues])
                // .withCategory("config")
                .withDescription(
                    "Disabled exits temporary mode. Boost runs the heating at 30°C. Timer runs the heating at a custom temperature and duration.",
                ),
            e
                .numeric(durationKey, ea.ALL)
                // .withCategory("config")
                .withValueMin(1)
                .withValueMax(1440)
                .withValueStep(1)
                .withUnit("minutes")
                .withDescription("Boost Mode: Runs for up to 180 minutes. Timer Mode: Runs at a custom temperature for up to 24 hours."),
            e
                .numeric(targetTemperatureKey, ea.ALL)
                // .withCategory("config")
                .withValueMin(sonoffTpWgzbaTargetTemperatureRange.min)
                .withValueMax(sonoffTpWgzbaTargetTemperatureRange.max)
                .withValueStep(sonoffTpWgzbaTargetTemperatureRange.step)
                .withUnit("°C")
                .withDescription("In timer mode, the temperature can be set to 5-30°C."),
        ];

        const fromZigbee = [
            {
                cluster: clusterName,
                type: ["attributeReport", "readResponse"],
                convert: (model, msg, publish, options, meta) => {
                    if (
                        msg.data.temporaryMode === undefined &&
                        msg.data.temporaryModeTime === undefined &&
                        msg.data.temporaryModeTemp === undefined
                    ) {
                        return;
                    }
                    const mode =
                        msg.data.temporaryMode === undefined
                            ? undefined
                            : utils.getFromLookupByValue(msg.data.temporaryMode, sonoffTpWgzbaTemporaryAttributeModeLookup, undefined);
                    let duration: number | undefined;
                    if (msg.data.temporaryModeTime !== undefined) {
                        utils.assertNumber(msg.data.temporaryModeTime);
                        duration = msg.data.temporaryModeTime / 60;
                    }
                    let targetTemperature: number | undefined;
                    if (msg.data.temporaryModeTemp !== undefined) {
                        utils.assertNumber(msg.data.temporaryModeTemp);
                        targetTemperature = msg.data.temporaryModeTemp / sonoffTpWgzbaTemperatureScale;
                    }
                    return getSonoffTemporaryModeResult(resolveSonoffTemporaryModeReport(meta.state, mode, duration, targetTemperature));
                },
            } satisfies Fz.Converter<typeof clusterName, SonoffTpWgzba, ["attributeReport", "readResponse"]>,
            {
                cluster: clusterName,
                type: ["raw"],
                convert: (model, msg, publish, options, meta) => {
                    if (!(msg.data instanceof Buffer)) return;
                    const parsedRawCommand = parseSWVZFRawZclCommand(msg.data);
                    if (parsedRawCommand?.commandId !== 0x11) return;
                    const payload = parsedRawCommand.payload;
                    if (payload.length < 6) return;
                    const status = payload[0];
                    const statusText =
                        sonoffTpWgzbaTemporaryModeStatusLookup[status as keyof typeof sonoffTpWgzbaTemporaryModeStatusLookup] ?? "unknown";
                    logger.info(`TP-WGZBA temporary mode response status=${statusText} payload=${formatSonoffTrvzbtPayload(payload)}`, NS);
                    if (status !== 0x00) return;
                    const mode = utils.getFromLookupByValue(payload[1], sonoffTpWgzbaTemporaryCommandModeLookup, undefined);
                    return getSonoffTemporaryModeResult(resolveSonoffTemporaryModeReport(meta.state, mode, undefined, undefined));
                },
            } satisfies Fz.Converter<typeof clusterName, SonoffTpWgzba, ["raw"]>,
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: [modeKey, durationKey, targetTemperatureKey],
                convertSet: async (entity, property, value, meta) => {
                    const {state, modeWasProvided} = resolveSonoffTemporaryModeSet(meta, property, value);
                    if (state.mode !== "disabled" || modeWasProvided) {
                        const payload = Buffer.alloc(state.mode === "disabled" ? 5 : 7);
                        payload[0] = sonoffTpWgzbaTemporaryCommandModeLookup[state.mode];
                        if (state.mode !== "disabled") {
                            payload.writeUInt32LE(Math.round(state.duration * 60), 1);
                            payload.writeInt16LE(Math.round(state.targetTemperature * sonoffTpWgzbaTemperatureScale), 5);
                        }
                        await entity.command<typeof clusterName, typeof commandName, SonoffTpWgzba>(
                            clusterName,
                            commandName,
                            {data: Array.from(payload)},
                            disableDefaultResponseOptions,
                        );
                    }
                    return {state: getSonoffTemporaryModeResult(state)};
                },
                convertGet: async (entity) => {
                    await entity.command<typeof clusterName, typeof commandName, SonoffTpWgzba>(
                        clusterName,
                        commandName,
                        {data: [0xff, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]},
                        disableDefaultResponseOptions,
                    );
                },
            },
        ];

        return {exposes, fromZigbee, toZigbee, isModernExtend: true};
    },
    tpWgzbaHvacNotification: (): ModernExtend => {
        const clusterName = "customSonoffTpWgzba";
        const exposes = [
            e.binary("open_window_detected", ea.STATE, true, false).withDescription("Indicates whether open window detection was triggered."),
        ];
        const fromZigbee: Fz.Converter<typeof clusterName, SonoffTpWgzba, ["attributeReport", "readResponse"]>[] = [
            {
                cluster: clusterName,
                type: ["attributeReport", "readResponse"],
                convert: (model, msg) => {
                    if (msg.data.hvacMessageNotification === undefined) return;
                    const data = Buffer.from(Array.from(msg.data.hvacMessageNotification));
                    if (data.length < 3 || data[0] !== 0x00 || data[1] < 1) return;
                    return {open_window_detected: data[2] === 0x01};
                },
            },
        ];

        return {exposes, fromZigbee, toZigbee: [], isModernExtend: true};
    },
    tpWgzbaFactoryReset: (): ModernExtend => {
        const key = "factory_reset";
        const exposes = e
            .enum(key, ea.SET, ["reset"])
            .withCategory("config")
            .withDescription("Resetting the device will restore its factory settings and erase all device data. Please proceed with caution.");
        const toZigbee: Tz.Converter[] = [
            {
                key: [key],
                convertSet: async (entity, key, value) => {
                    utils.validateValue(value, ["reset"]);
                    await entity.command("genBasic", "resetFactDefault", {}, disableDefaultResponseOptions);
                },
            },
        ];

        return {exposes: [exposes], toZigbee, isModernExtend: true};
    },
    tpWgzbaNtcTemperature: (): ModernExtend => {
        const clusterName = "customSonoffTpWgzba";
        const exposes = [
            e
                .numeric("ntc_temperature", ea.STATE)
                .withLabel("NTC temperature")
                .withUnit("°C")
                .withDescription("Current external NTC temperature, null when the sensor reports a fault (see ntc_sensor_status).")
                // The device reports this every few seconds and the probe signal is noisy, so keep it out of the HA database unless enabled
                .withHomeAssistant({enabledByDefault: false}),
            e
                .enum("ntc_sensor_status", ea.STATE, sonoffTpWgzbaNtcSensorStatusValues)
                .withLabel("NTC sensor status")
                .withCategory("diagnostic")
                .withDescription("Status of the external NTC sensor."),
        ];
        const fromZigbee: Fz.Converter<typeof clusterName, SonoffTpWgzba, ["attributeReport", "readResponse"]>[] = [
            {
                cluster: clusterName,
                type: ["attributeReport", "readResponse"],
                convert: (model, msg) => {
                    if (msg.data.currentNtcTemperature === undefined) return;
                    const {temperature, status} = parseSonoffTpWgzbaNtcTemperature(msg.data.currentNtcTemperature);
                    return {ntc_temperature: temperature, ntc_sensor_status: status};
                },
            },
        ];

        return {exposes, fromZigbee, isModernExtend: true};
    },
    cyclicTimedIrrigation: (): ModernExtend => {
        const exposes = e
            .composite("cyclic_timed_irrigation", "cyclic_timed_irrigation", ea.ALL)
            .withDescription("Smart water valve cycle timing irrigation")
            .withFeature(e.numeric("current_count", ea.STATE).withDescription("Number of times it has been executed").withUnit("times"))
            .withFeature(
                e
                    .numeric("total_number", ea.STATE_SET)
                    .withDescription("Total times of circulating irrigation")
                    .withUnit("times")
                    .withValueMin(0)
                    .withValueMax(100),
            )
            .withFeature(
                e
                    .numeric("irrigation_duration", ea.STATE_SET)
                    .withDescription("Single irrigation duration")
                    .withUnit("seconds")
                    .withValueMin(0)
                    .withValueMax(86400),
            )
            .withFeature(
                e
                    .numeric("irrigation_interval", ea.STATE_SET)
                    .withDescription("Time interval between two adjacent irrigation")
                    .withUnit("seconds")
                    .withValueMin(0)
                    .withValueMax(86400),
            );
        const fromZigbee = [
            {
                cluster: "customClusterEwelink",
                type: ["attributeReport", "readResponse"],
                convert: (model, msg, publish, options, meta) => {
                    const attributeKey = 0x5008; // attr
                    if (attributeKey in msg.data) {
                        // logger.debug(` from zigbee 0x5008 cluster ${msg.data[attributeKey]} `, NS);
                        // logger.debug(msg.data[attributeKey]);

                        //logger.debug(`meta.rawData details:`, NS);
                        //logger.debug(`  - Hex: ${msg.meta.rawData.toString('hex')}`, NS);
                        const rawData = msg.meta.rawData;

                        /*eg：raw data: 082b0a0850420a0101000000ef00000064*/
                        /*zcl frame: 082b0a  attrid: 0850  data type :42   data payload:0a0101000000ef00000064*/
                        /*0a:data len 01:currentCount 01:totalNumber 00 00 00 ef:irrigationDurationBuffer 00 00 00 64:irrigationIntervalBuffer*/
                        const dataStartIndex = 7; /*data payload start index*/

                        //logger.debug(`rawData====> ${rawData[0+dataStartIndex]} ${rawData[1+dataStartIndex]} ${rawData[2+dataStartIndex]} ${rawData[3+dataStartIndex]} ${rawData[4+dataStartIndex]} ${rawData[5+dataStartIndex]} `, NS);
                        //logger.debug(`rawData====> ${rawData[6+dataStartIndex]} ${rawData[7+dataStartIndex]} ${rawData[8+dataStartIndex]} ${rawData[9+dataStartIndex]} `, NS);

                        const currentCountBuffer = rawData.readUInt8(0 + dataStartIndex);
                        const totalNumberBuffer = rawData.readUInt8(1 + dataStartIndex);

                        const irrigationDurationBuffer = rawData.readUInt32BE(2 + dataStartIndex);

                        const irrigationIntervalBuffer = rawData.readUInt32BE(6 + dataStartIndex);

                        //logger.debug(`currentCountBuffer ${currentCountBuffer}`, NS);
                        //logger.debug(`totalNumberOfTimesBuffer ${totalNumberBuffer}`, NS);
                        //logger.debug(`irrigationDurationBuffer ${irrigationDurationBuffer}`, NS);
                        //logger.debug(`irrigationIntervalBuffer ${irrigationIntervalBuffer}`, NS);

                        return {
                            cyclic_timed_irrigation: {
                                current_count: currentCountBuffer,
                                total_number: totalNumberBuffer,
                                irrigation_duration: irrigationDurationBuffer,
                                irrigation_interval: irrigationIntervalBuffer,
                            },
                        };
                    }
                },
            } satisfies Fz.Converter<"customClusterEwelink", undefined, ["attributeReport", "readResponse"]>,
        ];
        const toZigbee: Tz.Converter[] = [
            {
                key: ["cyclic_timed_irrigation"],
                convertSet: async (entity, key, value, meta) => {
                    // logger.debug(`to zigbee cyclic_timed_irrigation ${key}`, NS);
                    // const currentCount:string = 'current_count';
                    // logger.debug(`to zigbee cyclic_timed_irrigation ${value[currentCount as keyof typeof value]}`, NS);
                    const totalNumber: string = "total_number";
                    // logger.debug(`to zigbee cyclic_timed_irrigation ${value[totalNumber as keyof typeof value]}`, NS);
                    const irrigationDuration: string = "irrigation_duration";
                    // logger.debug(`to zigbee cyclic_timed_irrigation ${value[irrigationDuration as keyof typeof value]}`, NS);
                    const irrigationInterval: string = "irrigation_interval";
                    // logger.debug(`to zigbee cyclic_timed_irrigation ${value[irrigationInterval as keyof typeof value]}`, NS);

                    // const payloadValue = [];
                    const payloadValue: Uint8Array = new Uint8Array(11);
                    payloadValue[0] = 0x0a;
                    payloadValue[1] = 0x00;
                    payloadValue[2] = value[totalNumber as keyof typeof value] & 0xff;

                    payloadValue[3] = (value[irrigationDuration as keyof typeof value] >> 24) & 0xff;
                    payloadValue[4] = (value[irrigationDuration as keyof typeof value] >> 16) & 0xff;
                    payloadValue[5] = (value[irrigationDuration as keyof typeof value] >> 8) & 0xff;
                    payloadValue[6] = value[irrigationDuration as keyof typeof value] & 0xff;

                    payloadValue[7] = (value[irrigationInterval as keyof typeof value] >> 24) & 0xff;
                    payloadValue[8] = (value[irrigationInterval as keyof typeof value] >> 16) & 0xff;
                    payloadValue[9] = (value[irrigationInterval as keyof typeof value] >> 8) & 0xff;
                    payloadValue[10] = value[irrigationInterval as keyof typeof value] & 0xff;

                    const payload = {[0x5008]: {value: payloadValue, type: 0x42}};
                    await entity.write("customClusterEwelink", payload, defaultResponseOptions);
                    return {state: {[key]: value}};
                },
                convertGet: async (entity, key, meta) => {
                    await entity.read("customClusterEwelink", [0x5008], defaultResponseOptions);
                },
            },
        ];

        return {
            exposes: [exposes],
            fromZigbee,
            toZigbee,
            isModernExtend: true,
        };
    },
    cyclicQuantitativeIrrigation: (): ModernExtend => {
        const exposes = e
            .composite("cyclic_quantitative_irrigation", "cyclic_quantitative_irrigation", ea.ALL)
            .withDescription("Smart water valve circulating quantitative irrigation")
            .withFeature(e.numeric("current_count", ea.STATE).withDescription("Number of times it has been executed").withUnit("times"))
            .withFeature(
                e
                    .numeric("total_number", ea.STATE_SET)
                    .withDescription("Total times of circulating irrigation")
                    .withUnit("times")
                    .withValueMin(0)
                    .withValueMax(100),
            )
            .withFeature(
                e
                    .numeric("irrigation_capacity", ea.STATE_SET)
                    .withDescription("Single irrigation capacity")
                    .withUnit("liter")
                    .withValueMin(0)
                    .withValueMax(6500),
            )
            .withFeature(
                e
                    .numeric("irrigation_interval", ea.STATE_SET)
                    .withDescription("Time interval between two adjacent irrigation")
                    .withUnit("seconds")
                    .withValueMin(0)
                    .withValueMax(86400),
            );
        const fromZigbee = [
            {
                cluster: "customClusterEwelink",
                type: ["attributeReport", "readResponse"],
                convert: (model, msg, publish, options, meta) => {
                    const attributeKey = 0x5009; // attr
                    if (attributeKey in msg.data) {
                        // logger.debug(` from zigbee 0x5009 cluster ${msg.data[attributeKey]} `, NS);
                        // logger.debug(msg.data[attributeKey]);
                        const rawData = msg.meta.rawData;

                        /*eg：raw data: 082b0a0850420a0101000000ef00000064*/
                        /*zcl frame: 082b0a  attrid: 0850  data type :42   data payload:0a0101000000ef00000064*/
                        /*0a:data len 01:currentCount 01:totalNumber 00 00 00 ef:irrigationCapacityBuffer 00 00 00 64:irrigationIntervalBuffer*/
                        const dataStartIndex = 7; /*data payload start index*/

                        //logger.debug(`rawData====> ${rawData[0+dataStartIndex]} ${rawData[1+dataStartIndex]} ${rawData[2+dataStartIndex]} ${rawData[3+dataStartIndex]} ${rawData[4+dataStartIndex]} ${rawData[5+dataStartIndex]} `, NS);
                        //logger.debug(`rawData====> ${rawData[6+dataStartIndex]} ${rawData[7+dataStartIndex]} ${rawData[8+dataStartIndex]} ${rawData[9+dataStartIndex]} `, NS);
                        const currentCountBuffer = rawData.readUInt8(0 + dataStartIndex);
                        const totalNumberBuffer = rawData.readUInt8(1 + dataStartIndex);

                        const irrigationCapacityBuffer = rawData.readUInt32BE(2 + dataStartIndex);

                        const irrigationIntervalBuffer = rawData.readUInt32BE(6 + dataStartIndex);

                        //logger.debug(`currentCountBuffer ${currentCountBuffer}`, NS);
                        //logger.debug(`totalNumberBuffer ${totalNumberBuffer}`, NS);
                        //logger.debug(`irrigationCapacityBuffer ${irrigationCapacityBuffer}`, NS);
                        //logger.debug(`irrigationIntervalBuffer ${irrigationIntervalBuffer}`, NS);

                        return {
                            cyclic_quantitative_irrigation: {
                                current_count: currentCountBuffer,
                                total_number: totalNumberBuffer,
                                irrigation_capacity: irrigationCapacityBuffer,
                                irrigation_interval: irrigationIntervalBuffer,
                            },
                        };
                    }
                },
            } satisfies Fz.Converter<"customClusterEwelink", undefined, ["attributeReport", "readResponse"]>,
        ];
        const toZigbee: Tz.Converter[] = [
            {
                key: ["cyclic_quantitative_irrigation"],
                convertSet: async (entity, key, value, meta) => {
                    // logger.debug(`to zigbee cyclic_Quantitative_irrigation ${key}`, NS);
                    // const currentCount:string = 'current_count';
                    // logger.debug(`to zigbee cyclic_Quantitative_irrigation ${value[currentCount as keyof typeof value]}`, NS);
                    const totalNumber: string = "total_number";
                    // logger.debug(`to zigbee cyclic_Quantitative_irrigation ${value[totalNumber as keyof typeof value]}`, NS);
                    const irrigationCapacity: string = "irrigation_capacity";
                    // logger.debug(`to zigbee cyclic_Quantitative_irrigation ${value[irrigationCapacity as keyof typeof value]}`, NS);
                    const irrigationInterval: string = "irrigation_interval";
                    // logger.debug(`to zigbee cyclic_Quantitative_irrigation ${value[irrigationInterval as keyof typeof value]}`, NS);

                    const payloadValue: Uint8Array = new Uint8Array(11);
                    payloadValue[0] = 0x0a;
                    payloadValue[1] = 0x00;
                    payloadValue[2] = value[totalNumber as keyof typeof value] & 0xff;

                    payloadValue[3] = (value[irrigationCapacity as keyof typeof value] >> 24) & 0xff;
                    payloadValue[4] = (value[irrigationCapacity as keyof typeof value] >> 16) & 0xff;
                    payloadValue[5] = (value[irrigationCapacity as keyof typeof value] >> 8) & 0xff;
                    payloadValue[6] = value[irrigationCapacity as keyof typeof value] & 0xff;

                    payloadValue[7] = (value[irrigationInterval as keyof typeof value] >> 24) & 0xff;
                    payloadValue[8] = (value[irrigationInterval as keyof typeof value] >> 16) & 0xff;
                    payloadValue[9] = (value[irrigationInterval as keyof typeof value] >> 8) & 0xff;
                    payloadValue[10] = value[irrigationInterval as keyof typeof value] & 0xff;

                    const payload = {[0x5009]: {value: payloadValue, type: 0x42}};
                    await entity.write("customClusterEwelink", payload, defaultResponseOptions);
                    return {state: {[key]: value}};
                },
                convertGet: async (entity, key, meta) => {
                    await entity.read("customClusterEwelink", [0x5009], defaultResponseOptions);
                },
            },
        ];

        return {
            exposes: [exposes],
            fromZigbee,
            toZigbee,
            isModernExtend: true,
        };
    },
    externalSwitchTriggerMode: (args: ExternalSwitchTypeCfgAgs = {}): ModernExtend => {
        const clusterName = "customClusterEwelink" as const;
        const attributeName = "externalTriggerMode" as const;
        const {endpointNames = undefined, values = ["edge", "pulse", "following(off)", "following(on)"]} = args;
        const description: string =
            `External trigger mode, which can be one of ${values.join(", ")}. ` +
            "The appropriate triggering mode can be selected according to the type of " +
            "external switch to achieve a better use experience.";

        const exposes: Expose[] = utils.exposeEndpoints(
            e.enum("external_trigger_mode", ea.ALL, values).withDescription(description).withCategory("config"),
            endpointNames,
        );

        const fromZigbee = [
            {
                cluster: clusterName,
                type: ["attributeReport", "readResponse"],
                convert: (model, msg, publish, options, meta) => {
                    const lookup: KeyValue = {edge: 0, pulse: 1, "following(off)": 2, "following(on)": 130};
                    // logger.debug(`from zigbee msg.data['externalTriggerMode'] ${msg.data['externalTriggerMode']}`, NS);
                    if (msg.data.externalTriggerMode !== undefined) {
                        let switchType = "edge";
                        for (const name in lookup) {
                            if (lookup[name] === msg.data.externalTriggerMode) {
                                switchType = name;
                                break;
                            }
                        }
                        // logger.debug(`form zigbee switchType ${switchType}`, NS);
                        const property = endpointNames
                            ? utils.postfixWithEndpointName("external_trigger_mode", msg, model, meta)
                            : "external_trigger_mode";
                        return {[property]: switchType};
                    }
                },
            } satisfies Fz.Converter<typeof clusterName, SonoffEwelink, ["attributeReport", "readResponse"]>,
        ];
        const toZigbee: Tz.Converter[] = [
            {
                key: ["external_trigger_mode"],
                convertSet: async (entity, key, value, meta) => {
                    utils.assertString(value, key);
                    value = value.toLowerCase();
                    const lookup = {edge: 0, pulse: 1, "following(off)": 2, "following(on)": 130};
                    const tmpValue = utils.getFromLookup(value, lookup);
                    await entity.write<typeof clusterName, SonoffEwelink>(clusterName, {[attributeName]: tmpValue}, defaultResponseOptions);
                    return {state: {[key]: value}};
                },
                convertGet: async (entity, key, meta) => {
                    await entity.read<typeof clusterName, SonoffEwelink>(clusterName, [attributeName], defaultResponseOptions);
                },
            },
        ];
        return {
            exposes: exposes,
            fromZigbee,
            toZigbee,
            isModernExtend: true,
        };
    },
    // Bitmap on endpoint 1 with one bit per channel; when set, the channel only reports single presses.
    singlePressOnly: (args: {endpointNames?: string[]; gate: FirmwareFeatureGate}): ModernExtend => {
        const clusterName = "customClusterEwelink";
        const {endpointNames, gate} = args;
        const keys = endpointNames ? endpointNames.map((name) => `single_press_only_${name}`) : ["single_press_only"];
        const exposes = keys.map((key) =>
            e
                .binary(key, ea.ALL, "ON", "OFF")
                .withCategory("config")
                .withDescription("Respond faster to a single press, double and long press actions are disabled"),
        );
        const fromZigbee = [
            {
                cluster: clusterName,
                type: ["attributeReport", "readResponse"],
                convert: (model, msg) => {
                    const value = msg.data.pulseFastClickEnableBitmap;
                    if (value === undefined) return;
                    return Object.fromEntries(keys.map((key, i) => [key, value & (1 << i) ? "ON" : "OFF"]));
                },
            } satisfies Fz.Converter<typeof clusterName, SonoffEwelink, ["attributeReport", "readResponse"]>,
        ];
        const toZigbee: Tz.Converter[] = [
            {
                key: ["single_press_only"],
                convertSet: async (entity, key, value, meta) => {
                    const fullKey = endpointNames ? `${key}_${meta.endpoint_name}` : key;
                    const bitmap = keys.reduce((acc, k, i) => ((k === fullKey ? value : meta.state[k]) === "ON" ? acc | (1 << i) : acc), 0);
                    await meta.device
                        .getEndpoint(1)
                        .write<typeof clusterName, SonoffEwelink>(clusterName, {pulseFastClickEnableBitmap: bitmap}, defaultResponseOptions);
                    return {state: {[key]: value}};
                },
                convertGet: async (entity, key, meta) => {
                    await meta.device.getEndpoint(1).read<typeof clusterName, SonoffEwelink>(clusterName, ["pulseFastClickEnableBitmap"]);
                },
            },
        ];
        const configure: Configure[] = [
            async (device) => {
                if (gate(device)) await device.getEndpoint(1).read<typeof clusterName, SonoffEwelink>(clusterName, ["pulseFastClickEnableBitmap"]);
            },
        ];
        return withConditionalExpose({exposes, fromZigbee, toZigbee, configure, isModernExtend: true}, gate);
    },
    // 0xFC11/0x5002 CHAR_STR TLV: [0x03, enable(0|1), 0x01, halfSeconds(0..240 => 0..120s)].
    zbrbsUpperLimitCompensation: (gate: FirmwareFeatureGate): ModernExtend => {
        const clusterName = "customClusterEwelink";
        const attributeName = "upperLimitCompensation";
        const enableKey = "manual_calibration_compensation";
        const timeKey = "manual_calibration_compensation_time";
        const defaultTimeSeconds = 10;
        const maxTimeSeconds = 120;
        const stepSeconds = 0.5;
        const maxTimeRaw = maxTimeSeconds / stepSeconds;
        // readResponse inserts 1-byte status (0x00) before CHAR_STR (0x42).
        const readResponsePattern = Buffer.from([0x02, 0x50, 0x00, Zcl.DataType.CHAR_STR]);
        const attributeReportPattern = Buffer.from([0x02, 0x50, Zcl.DataType.CHAR_STR]);

        const decodeCompensationTlv = (
            enableByte: number,
            valueLen: number,
            timeRaw: number,
        ): {enabled: boolean; timeSeconds: number} | undefined => {
            if (valueLen !== 0x01 || (enableByte !== 0x00 && enableByte !== 0x01) || timeRaw > maxTimeRaw) return;
            return {enabled: enableByte === 0x01, timeSeconds: timeRaw * stepSeconds};
        };

        // Read raw bytes because CHAR_STR UTF-8 decoding corrupts >= 64s (0x80..0xF0).
        const parseRawPayload = (rawData: Buffer, type: "attributeReport" | "readResponse"): {enabled: boolean; timeSeconds: number} | undefined => {
            if (rawData.length < 7) return;
            const headerLen = (rawData[0] & 0x04) !== 0 ? 5 : 3;
            const pattern = type === "readResponse" ? readResponsePattern : attributeReportPattern;
            const payloadIndex = rawData.indexOf(pattern, headerLen);
            if (payloadIndex === -1) return;

            const lenIndex = payloadIndex + pattern.length;
            if (rawData.length < lenIndex + 4 || rawData[lenIndex] < 3) return;
            return decodeCompensationTlv(rawData[lenIndex + 1], rawData[lenIndex + 2], rawData[lenIndex + 3]);
        };

        const parseCompensationSeconds = (raw: unknown): number => {
            utils.assertNumber(raw, timeKey);
            if (!Number.isFinite(raw) || raw < 0 || raw > maxTimeSeconds) {
                throw new Error(`${timeKey} must be between 0 and ${maxTimeSeconds} seconds`);
            }
            if (Math.abs(raw / stepSeconds - Math.round(raw / stepSeconds)) > 1e-6) {
                throw new Error(`${timeKey} must be a multiple of ${stepSeconds} seconds`);
            }
            return Math.round(raw / stepSeconds) * stepSeconds;
        };

        const exposes = [
            e
                .binary(enableKey, ea.ALL, "ON", "OFF")
                .withCategory("config")
                .withDescription("Enable Extra Time in manual calibration mode to add additional runtime when fully opening/closing the blind"),
            e
                .numeric(timeKey, ea.ALL)
                .withValueMin(0)
                .withValueMax(maxTimeSeconds)
                .withValueStep(stepSeconds)
                .withUnit("s")
                .withCategory("config")
                .withDescription(
                    "Position accuracy with manual calibration may drift slightly over long-term use. Extra Time adds additional runtime to keep the blind opening/closing as expected. When enabled: Actual travel time = Calibrated travel time + Extra time",
                ),
        ];

        const fromZigbee = [
            {
                cluster: clusterName,
                type: ["attributeReport", "readResponse"],
                convert: (model, msg) => {
                    const attrValue = msg.data[attributeName];
                    if (attrValue === undefined) return;

                    let parsed: {enabled: boolean; timeSeconds: number} | undefined;
                    if (Buffer.isBuffer(msg.meta?.rawData)) {
                        parsed = parseRawPayload(msg.meta.rawData, msg.type);
                    }
                    // Fallback when rawData is absent (ASCII < 0x80 only).
                    if (!parsed && typeof attrValue === "string" && attrValue.length >= 3) {
                        parsed = decodeCompensationTlv(attrValue.charCodeAt(0), attrValue.charCodeAt(1), attrValue.charCodeAt(2));
                    }
                    if (!parsed) return;

                    return {
                        [enableKey]: parsed.enabled ? "ON" : "OFF",
                        [timeKey]: parsed.timeSeconds,
                    };
                },
            } satisfies Fz.Converter<typeof clusterName, SonoffEwelink, ["attributeReport", "readResponse"]>,
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: [enableKey, timeKey],
                convertSet: async (entity, key, value, meta) => {
                    const message = meta.message ?? {};
                    // Normalize both keys from (key, value) and meta.message to avoid key-order drift.
                    const enableRaw = key === enableKey ? value : message[enableKey];
                    const timeRaw = key === timeKey ? value : message[timeKey];

                    let enabled: boolean;
                    if (enableRaw !== undefined) {
                        utils.assertString(enableRaw, enableKey);
                        const upper = enableRaw.toUpperCase();
                        if (upper !== "ON" && upper !== "OFF") {
                            throw new Error(`Invalid value '${enableRaw}' for '${enableKey}', expected 'ON' or 'OFF'`);
                        }
                        enabled = upper === "ON";
                    } else {
                        const cachedEnable = meta.state[enableKey];
                        enabled = typeof cachedEnable === "string" ? cachedEnable.toUpperCase() === "ON" : cachedEnable === true;
                    }

                    // Preserve explicit time when provided; otherwise 0s on disable, cached/default 10s on enable.
                    let timeSeconds: number;
                    if (timeRaw !== undefined) {
                        timeSeconds = parseCompensationSeconds(timeRaw);
                    } else if (!enabled) {
                        timeSeconds = 0;
                    } else if (typeof meta.state[timeKey] === "number" && meta.state[timeKey] > 0 && meta.state[timeKey] <= maxTimeSeconds) {
                        timeSeconds = parseCompensationSeconds(meta.state[timeKey]);
                    } else {
                        timeSeconds = defaultTimeSeconds;
                    }

                    // writeCharStr sends arrays verbatim, so include the leading 0x03 length byte.
                    const rawTime = Math.round(timeSeconds / stepSeconds);
                    const payload = [0x03, enabled ? 0x01 : 0x00, 0x01, rawTime];
                    await entity.write<typeof clusterName, SonoffEwelink>(clusterName, {[attributeName]: payload}, defaultResponseOptions);

                    return {
                        state: {
                            [enableKey]: enabled ? "ON" : "OFF",
                            [timeKey]: timeSeconds,
                        },
                    };
                },
                convertGet: async (entity) => {
                    await entity.read<typeof clusterName, SonoffEwelink>(clusterName, [attributeName], defaultResponseOptions);
                },
            },
        ];

        const configure: Configure[] = [
            async (device) => {
                if (!gate(device)) return;
                await readAttributesInBatches<typeof clusterName, SonoffEwelink>(
                    clusterName,
                    [attributeName],
                    device.getEndpoint(1),
                    defaultResponseOptions,
                );
            },
        ];

        return withConditionalExpose({exposes, fromZigbee, toZigbee, configure, isModernExtend: true}, gate);
    },
    // Expose only windowCoveringMode (0x0017) bit0; avoid coverMode: true exposing unused bits.
    zbrbsMotorReversal: (): ModernExtend => {
        const key = "motor_reversal";
        const exposes = [
            e
                .binary(key, ea.ALL, "ON", "OFF")
                .withCategory("config")
                .withDescription("Reverse the motor direction for both Zigbee commands and external switch controls."),
        ];

        const fromZigbee = [
            {
                cluster: "closuresWindowCovering",
                type: ["attributeReport", "readResponse"],
                convert: (model, msg) => {
                    if (msg.data.windowCoveringMode !== undefined) {
                        return {[key]: (msg.data.windowCoveringMode & 0x01) !== 0 ? "ON" : "OFF"};
                    }
                },
            } satisfies Fz.Converter<"closuresWindowCovering", undefined, ["attributeReport", "readResponse"]>,
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: [key],
                convertSet: async (entity, _key, value, meta) => {
                    utils.assertString(value, _key);
                    const upper = value.toUpperCase();
                    if (upper !== "ON" && upper !== "OFF") {
                        throw new Error(`Invalid value '${value}' for '${_key}', expected 'ON' or 'OFF'`);
                    }
                    const reversed = upper === "ON";

                    // Read-modify-write bit0 to preserve higher bits (e.g. LED feedback).
                    let currentMode: unknown = utils.isEndpoint(entity)
                        ? entity.getClusterAttributeValue("closuresWindowCovering", "windowCoveringMode")
                        : undefined;
                    if (typeof currentMode !== "number" && utils.isEndpoint(entity)) {
                        const readResult = await entity.read("closuresWindowCovering", ["windowCoveringMode"]);
                        currentMode = readResult.windowCoveringMode;
                    }

                    const baseMode = typeof currentMode === "number" ? currentMode : 0;
                    const windowCoveringMode = reversed ? baseMode | 0x01 : baseMode & ~0x01;
                    await entity.write("closuresWindowCovering", {windowCoveringMode}, utils.getOptions(meta.mapped, entity));
                    return {state: {[key]: reversed ? "ON" : "OFF"}};
                },
                convertGet: async (entity) => {
                    await entity.read("closuresWindowCovering", ["windowCoveringMode"]);
                },
            },
        ];

        const configure: Configure[] = [
            async (device) => {
                await readAttributesInBatches("closuresWindowCovering", ["windowCoveringMode"], device.getEndpoint(1));
            },
        ];

        return {exposes, fromZigbee, toZigbee, configure, isModernExtend: true};
    },
    detachRelayModeControl: (relayCount: number): ModernExtend => {
        const clusterName = "customClusterEwelink";
        const attributeName = "detachRelayMode2";
        const exposes = e.composite("detach_relay_mode", "detach_relay_mode", ea.ALL).withCategory("config");
        if (1 === relayCount) {
            exposes
                .withDescription(
                    "Relay separation mode. Can be used when the load is a smart device (such as smart light), " +
                        "when we control the wall switch, do not want to turn off the power of the smart light, but through " +
                        "a scene command to control the smart light on or off, then we can enable the relay separation mode.",
                )
                .withFeature(e.binary("detach_relay_outlet1", ea.SET, "ENABLE", "DISABLE").withDescription("Enable/disable detach relay."));
        } else if (2 === relayCount) {
            exposes
                .withDescription(
                    "Relay separation mode. Can be used when the load is a smart device (such as smart light), " +
                        "when we control the wall switch, do not want to turn off the power of the smart light, but through " +
                        "a scene command to control the smart light on or off, then we can enable the relay separation mode.",
                )
                .withFeature(e.binary("detach_relay_outlet1", ea.SET, "ENABLE", "DISABLE").withDescription("Enable/disable detach relay."))
                .withFeature(e.binary("detach_relay_outlet2", ea.SET, "ENABLE", "DISABLE").withDescription("Enable/disable detach relay."));
        } else if (3 === relayCount) {
            exposes
                .withDescription(
                    "Relay separation mode. Can be used when the load is a smart device (such as smart light), " +
                        "when we control the wall switch, do not want to turn off the power of the smart light, but through " +
                        "a scene command to control the smart light on or off, then we can enable the relay separation mode.",
                )
                .withFeature(e.binary("detach_relay_outlet1", ea.SET, "ENABLE", "DISABLE").withDescription("Enable/disable detach relay."))
                .withFeature(e.binary("detach_relay_outlet2", ea.SET, "ENABLE", "DISABLE").withDescription("Enable/disable detach relay."))
                .withFeature(e.binary("detach_relay_outlet3", ea.SET, "ENABLE", "DISABLE").withDescription("Enable/disable detach relay."));
        }

        const fromZigbee = [
            {
                cluster: clusterName,
                type: ["attributeReport", "readResponse"],
                convert: (model, msg, publish, options, meta) => {
                    // Endpoint 1 holds the bitmap for all outlets, endpoint 2 of MINI-ZB2GS-L always reports 0
                    if (msg.endpoint.ID === 1 && msg.data.detachRelayMode2 !== undefined) {
                        const detachMode = msg.data.detachRelayMode2;
                        logger.debug(`form zigbee detachRelayMode2 ${detachMode}`, NS);

                        const datachRelayStatus = {
                            detach_relay_outlet1: "DISABLE",
                            detach_relay_outlet2: "DISABLE",
                            detach_relay_outlet3: "DISABLE",
                        };

                        if ((detachMode & 0x01) !== 0) {
                            datachRelayStatus.detach_relay_outlet1 = "ENABLE";
                        }
                        if ((detachMode & 0x02) !== 0) {
                            datachRelayStatus.detach_relay_outlet2 = "ENABLE";
                        }
                        if ((detachMode & 0x04) !== 0) {
                            datachRelayStatus.detach_relay_outlet3 = "ENABLE";
                        }
                        return {detach_relay_mode: datachRelayStatus};
                    }
                },
            } satisfies Fz.Converter<typeof clusterName, SonoffEwelink, ["attributeReport", "readResponse"]>,
        ];
        const toZigbee: Tz.Converter[] = [
            {
                key: ["detach_relay_mode"],
                convertSet: async (entity, key, value, meta) => {
                    // logger.debug(`from zigbee 'key' ${key}`, NS);
                    const detachRelay1 = "detach_relay_outlet1";
                    // logger.debug(`from zigbee detachRelay1: ${value[detachRelay1 as keyof typeof value]}`, NS);
                    const detachRelay2 = "detach_relay_outlet2";
                    // logger.debug(`from zigbee detachRelay2: ${value[detachRelay2 as keyof typeof value]}`, NS);
                    const detachRelay3 = "detach_relay_outlet3";
                    // logger.debug(`from zigbee detachRelay3: ${value[detachRelay3 as keyof typeof value]}`, NS);
                    let detachRelayMask = 0;

                    if (value[detachRelay1 as keyof typeof value] === "ENABLE") {
                        detachRelayMask |= 0x01;
                    } else {
                        detachRelayMask &= ~0x01;
                    }
                    if (value[detachRelay2 as keyof typeof value] === "ENABLE") {
                        detachRelayMask |= 0x02;
                    } else {
                        detachRelayMask &= ~0x02;
                    }
                    if (value[detachRelay3 as keyof typeof value] === "ENABLE") {
                        detachRelayMask |= 0x04;
                    } else {
                        detachRelayMask &= ~0x04;
                    }
                    // logger.info(`from zigbee detachRelayMask: ${detachRelayMask}`, NS);
                    await entity.write<typeof clusterName, SonoffEwelink>(clusterName, {[attributeName]: detachRelayMask}, defaultResponseOptions);
                    return {state: {[key]: value}};
                },
                convertGet: async (entity, key, meta) => {
                    await entity.read<typeof clusterName, SonoffEwelink>(clusterName, [attributeName], defaultResponseOptions);
                },
            },
        ];
        return {
            exposes: [exposes],
            fromZigbee,
            toZigbee,
            isModernExtend: true,
        };
    },
    buildOverloadProtectionPayload: (value: KeyValueAny, powerMaxLimit: number, currentMaxLimit: number): Uint8Array => {
        let maxCurrent = 1000 * Number(value.max_current ?? 0);
        const minCurrent = 1000 * Number(value.min_current ?? 0);
        const maxVoltage = 1000 * Number(value.max_voltage ?? 0);
        const minVoltage = 1000 * Number(value.min_voltage ?? 0);
        let maxPower = 1000 * Number(value.max_power ?? 0);
        const minPower = 1000 * Number(value.min_power ?? 0);
        const enableMinCurrent = value.enable_min_current;
        const enableMaxVoltage = value.enable_max_voltage;
        const enableMinVoltage = value.enable_min_voltage;
        const enableMinPower = value.enable_min_power;
        const payloadValue: Uint8Array = new Uint8Array(30);
        let index = 0;

        payloadValue[index++] = 0;
        payloadValue[index++] = 0x04;
        payloadValue[index++] = 27;
        payloadValue[index++] = 1;
        payloadValue[index++] = 0;
        payloadValue[index++] = 1;

        if (maxCurrent === 0) {
            maxCurrent = currentMaxLimit * 1000;
        }
        payloadValue[index++] = maxCurrent & 0xff;
        payloadValue[index++] = (maxCurrent >> 8) & 0xff;
        payloadValue[index++] = (maxCurrent >> 16) & 0xff;
        payloadValue[index++] = (maxCurrent >> 24) & 0xff;

        if (enableMinCurrent === "ENABLE") {
            payloadValue[3] |= 2;
            payloadValue[index++] = minCurrent & 0xff;
            payloadValue[index++] = (minCurrent >> 8) & 0xff;
            payloadValue[index++] = (minCurrent >> 16) & 0xff;
            payloadValue[index++] = (minCurrent >> 24) & 0xff;
        }

        if (enableMaxVoltage === "ENABLE") {
            payloadValue[4] |= 1;
            payloadValue[index++] = maxVoltage & 0xff;
            payloadValue[index++] = (maxVoltage >> 8) & 0xff;
            payloadValue[index++] = (maxVoltage >> 16) & 0xff;
            payloadValue[index++] = (maxVoltage >> 24) & 0xff;
        }

        if (enableMinVoltage === "ENABLE") {
            payloadValue[4] |= 2;
            payloadValue[index++] = minVoltage & 0xff;
            payloadValue[index++] = (minVoltage >> 8) & 0xff;
            payloadValue[index++] = (minVoltage >> 16) & 0xff;
            payloadValue[index++] = (minVoltage >> 24) & 0xff;
        }

        if (maxPower === 0) {
            maxPower = powerMaxLimit * 1000;
        }
        payloadValue[index++] = maxPower & 0xff;
        payloadValue[index++] = (maxPower >> 8) & 0xff;
        payloadValue[index++] = (maxPower >> 16) & 0xff;
        payloadValue[index++] = (maxPower >> 24) & 0xff;

        if (enableMinPower === "ENABLE") {
            payloadValue[5] |= 2;
            payloadValue[index++] = minPower & 0xff;
            payloadValue[index++] = (minPower >> 8) & 0xff;
            payloadValue[index++] = (minPower >> 16) & 0xff;
            payloadValue[index++] = (minPower >> 24) & 0xff;
        }

        payloadValue[0] = index - 1;
        payloadValue[2] = payloadValue[0] - 2;

        if (payloadValue[3] === 3 && minCurrent >= maxCurrent) {
            throw new Error("Invalid input: maximum current must be greater than the minimum current ");
        }

        if (payloadValue[4] === 3 && minVoltage >= maxVoltage) {
            throw new Error("Invalid input: maximum voltage must be greater than the minimum voltage ");
        }

        if (payloadValue[5] === 3 && minPower >= maxPower) {
            throw new Error("Invalid input: maximum power must be greater than the minimum power ");
        }

        return payloadValue.slice(0, index);
    },
    overloadProtection: (powerMaxLimit: number, currentMaxLimit: number): ModernExtend => {
        const exposes = e
            .composite("overload_protection", "overload_protection", ea.ALL)
            .withDescription("Over load protection, max power and max current are required,other is optional")
            .withFeature(
                e
                    .numeric("max_power", ea.SET)
                    .withDescription("max power")
                    .withUnit("W")
                    .withValueMin(0.1)
                    .withValueMax(powerMaxLimit)
                    .withValueStep(0.1),
            )
            .withFeature(
                e.binary("enable_min_power", ea.SET, "ENABLE", "DISABLE").withDescription("Enable/disable lower limit of power overload protection."),
            )
            .withFeature(
                e
                    .numeric("min_power", ea.SET)
                    .withDescription("Lower limit of power overload protection")
                    .withUnit("W")
                    .withValueMin(0.1)
                    .withValueMax(powerMaxLimit)
                    .withValueStep(0.1),
            )
            .withFeature(
                e
                    .binary("enable_max_voltage", ea.SET, "ENABLE", "DISABLE")
                    .withDescription("Enable/disable upper limit of voltage overload protection.."),
            )
            .withFeature(
                e
                    .numeric("max_voltage", ea.SET)
                    .withDescription("Upper limit of voltage overload protection.")
                    .withUnit("V")
                    .withValueMin(165)
                    .withValueMax(277)
                    .withValueStep(1),
            )
            .withFeature(
                e
                    .binary("enable_min_voltage", ea.SET, "ENABLE", "DISABLE")
                    .withDescription("Enable/disable lower limit of voltage overload protection."),
            )
            .withFeature(
                e
                    .numeric("min_voltage", ea.SET)
                    .withDescription("Lower limit of voltage overload protection.")
                    .withUnit("V")
                    .withValueMin(165)
                    .withValueMax(277)
                    .withValueStep(1),
            )
            .withFeature(
                e
                    .numeric("max_current", ea.SET)
                    .withDescription("Upper limit of current overload protection.")
                    .withUnit("A")
                    .withValueMin(0.1)
                    .withValueMax(currentMaxLimit)
                    .withValueStep(0.1),
            )
            .withFeature(
                e
                    .binary("enable_min_current", ea.SET, "ENABLE", "DISABLE")
                    .withDescription("Enable/disable lower limit of current overload protection."),
            )
            .withFeature(
                e
                    .numeric("min_current", ea.SET)
                    .withDescription("Lower limit of current overload protection.")
                    .withUnit("A")
                    .withValueMin(0.1)
                    .withValueMax(currentMaxLimit)
                    .withValueStep(0.1),
            );
        const fromZigbee = [
            {
                cluster: "customClusterEwelink",
                type: ["attributeReport", "readResponse"],
                convert: (model, msg, publish, options, meta) => {
                    const attributeKey = 0x7003; // attr
                    if (attributeKey in msg.data) {
                        const rawData = msg.meta.rawData;
                        const dataStartIndex = 7;
                        let enableMaxCurrentBuffer = "DISABLE";
                        let enableMinCurrentBuffer = "DISABLE";
                        let enableMaxVoltageBuffer = "DISABLE";
                        let enableMinVoltageBuffer = "DISABLE";
                        let enableMinPowerBuffer = "DISABLE";
                        let enableMaxPowerBuffer = "DISABLE";
                        let maxCurrent = 0;
                        let minCurrent = 0;
                        let maxVoltage = 0;
                        let minVoltage = 0;
                        let maxActPower = 0;
                        let minActPower = 0;
                        const cfg_set_flag = rawData.readUInt8(1 + dataStartIndex);
                        let currentSetFlag = 0;
                        let voltageSetFlag = 0;
                        let actPowerSetFlag = 0;
                        let index = 3;

                        if (cfg_set_flag === 1) {
                            currentSetFlag = rawData.readUInt8(index + dataStartIndex);
                            index += 1;
                        } else if (cfg_set_flag === 2) {
                            voltageSetFlag = rawData.readUInt8(index + dataStartIndex);
                            index += 1;
                        } else if (cfg_set_flag === 3) {
                            actPowerSetFlag = rawData.readUInt8(index + dataStartIndex);
                            index += 1;
                        } else if (cfg_set_flag === 4) {
                            currentSetFlag = rawData.readUInt8(index + dataStartIndex);
                            voltageSetFlag = rawData.readUInt8(index + 1 + dataStartIndex);
                            actPowerSetFlag = rawData.readUInt8(index + 2 + dataStartIndex);
                            index += 3;
                        }

                        if (currentSetFlag === 1) {
                            enableMaxCurrentBuffer = "ENABLE";
                        } else if (currentSetFlag === 2) {
                            enableMinCurrentBuffer = "ENABLE";
                        } else if (currentSetFlag === 3) {
                            enableMaxCurrentBuffer = "ENABLE";
                            enableMinCurrentBuffer = "ENABLE";
                        }

                        if (voltageSetFlag === 1) {
                            enableMaxVoltageBuffer = "ENABLE";
                        } else if (voltageSetFlag === 2) {
                            enableMinVoltageBuffer = "ENABLE";
                        } else if (voltageSetFlag === 3) {
                            enableMaxVoltageBuffer = "ENABLE";
                            enableMinVoltageBuffer = "ENABLE";
                        }

                        if (actPowerSetFlag === 1) {
                            enableMaxPowerBuffer = "ENABLE";
                        } else if (actPowerSetFlag === 2) {
                            enableMinPowerBuffer = "ENABLE";
                        } else if (actPowerSetFlag === 3) {
                            enableMaxPowerBuffer = "ENABLE";
                            enableMinPowerBuffer = "ENABLE";
                        }

                        if (enableMaxCurrentBuffer === "ENABLE") {
                            maxCurrent = rawData.readUint32LE(index + dataStartIndex) / 1000;
                            index += 4;
                        }
                        if (enableMinCurrentBuffer === "ENABLE") {
                            minCurrent = rawData.readUint32LE(index + dataStartIndex) / 1000;
                            index += 4;
                        }
                        if (enableMaxVoltageBuffer === "ENABLE") {
                            maxVoltage = rawData.readUint32LE(index + dataStartIndex) / 1000;
                            index += 4;
                        }
                        if (enableMinVoltageBuffer === "ENABLE") {
                            minVoltage = rawData.readUint32LE(index + dataStartIndex) / 1000;
                            index += 4;
                        }
                        if (enableMaxPowerBuffer === "ENABLE") {
                            maxActPower = rawData.readUint32LE(index + dataStartIndex) / 1000;
                            index += 4;
                        }
                        if (enableMinPowerBuffer === "ENABLE") {
                            minActPower = rawData.readUint32LE(index + dataStartIndex) / 1000;
                            index += 4;
                        }

                        return {
                            overload_protection: {
                                enable_max_voltage: enableMaxVoltageBuffer,
                                enable_min_current: enableMinCurrentBuffer,
                                enable_min_power: enableMinPowerBuffer,
                                enable_min_voltage: enableMinVoltageBuffer,
                                ...(enableMaxCurrentBuffer === "ENABLE" ? {max_current: maxCurrent} : {}),
                                ...(enableMaxPowerBuffer === "ENABLE" ? {max_power: maxActPower} : {}),
                                ...(enableMaxVoltageBuffer === "ENABLE" ? {max_voltage: maxVoltage} : {}),
                                ...(enableMinCurrentBuffer === "ENABLE" ? {min_current: minCurrent} : {}),
                                ...(enableMinPowerBuffer === "ENABLE" ? {min_power: minActPower} : {}),
                                ...(enableMinVoltageBuffer === "ENABLE" ? {min_voltage: minVoltage} : {}),
                            },
                        };
                    }
                },
            } satisfies Fz.Converter<"customClusterEwelink", undefined, ["attributeReport", "readResponse"]>,
        ];
        const toZigbee: Tz.Converter[] = [
            {
                key: ["overload_protection"],
                convertSet: async (entity, key, value, meta) => {
                    const payloadValue = sonoffExtend.buildOverloadProtectionPayload(value, powerMaxLimit, currentMaxLimit);
                    // Write the private overload-protection payload so the device stores concrete thresholds instead of leaving them unset.
                    await entity.write("customClusterEwelink", {[0x7003]: {value: payloadValue, type: 0x42}}, defaultResponseOptions);
                    // Read back the private attribute immediately.
                    await entity.read("customClusterEwelink", [0x7003], defaultResponseOptions);
                    return {state: {[key]: value}};
                },
                convertGet: async (entity, key, meta) => {
                    await entity.read("customClusterEwelink", [0x7003], defaultResponseOptions);
                },
            },
        ];

        return {
            exposes: [exposes],
            toZigbee,
            fromZigbee,
            isModernExtend: true,
        };
    },
    swvznGenTimeCompatResponse: (): ModernExtend => {
        const onEvent: OnEvent.Handler[] = [
            (event) => {
                if ((event.type === "start" || event.type === "deviceJoined") && !event.data.device.customReadResponse) {
                    event.data.device.customReadResponse = (frame, endpoint) => {
                        if (!frame.isCluster("genTime")) {
                            return false;
                        }

                        const {time, timeZone, localTime, dstStart, dstEnd, dstShift} = getTimeClusterAttributes();

                        // XXX: we're replying to specific attributes, which could be incorrect (not based on the request attrIds)
                        endpoint
                            .readResponse("genTime", frame.header.transactionSequenceNumber, {
                                time,
                                timeZone,
                                localTime,
                                dstStart,
                                dstEnd,
                                dstShift,
                            })
                            .catch((e) => {
                                logger.warning(`SWV custom time response failed: ${e}`, NS);
                            });

                        return true;
                    };
                }
            },
        ];

        return {
            onEvent,
            isModernExtend: true,
        };
    },
    rainDelayEndDatetime: (): ModernExtend => {
        const exposes = [e.text("rain_delay_end_datetime", ea.STATE).withDescription("User triggered delay end time.")];

        const toZigbee: Tz.Converter[] = [];

        const fromZigbee: Fz.Converter<"customClusterEwelink", SonoffSwvzn, ["attributeReport", "readResponse"]>[] = [
            {
                cluster: "customClusterEwelink",
                type: ["attributeReport", "readResponse"],
                convert: (model, msg, publish, options, meta) => {
                    if (msg.data.rainDelayEndDatetime === undefined || msg.data.rainDelayEndDatetime === null) return;

                    const value = msg.data.rainDelayEndDatetime;
                    utils.assertNumber(value);

                    // When the set end time is reached, the device will report 0
                    if (value === 0) {
                        return {rain_delay_end_datetime: ""};
                    }

                    const offsetSeconds = getRuntimeLocalOffsetSeconds(value + YEAR_2000_IN_UTC);
                    const utcSeconds = deviceLocal2000ToUTCSeconds(value, offsetSeconds);
                    return {
                        rain_delay_end_datetime: formatUtcSecondsToIsoWithOffset(utcSeconds, offsetSeconds),
                    };
                },
            },
        ];

        return {
            exposes,
            fromZigbee,
            toZigbee,
            isModernExtend: true,
        };
    },
    valveAbnormalState: (dualChannel = false): ModernExtend => {
        const maxMask = dualChannel ? 0b111111 : 0b1111;
        const getValveAbnormalStates = (value: number): string[] => {
            const states: string[] = [];
            if ((value & 0b000001) !== 0) states.push(dualChannel ? "water_shortage_channel_1" : "water_shortage");
            if ((value & 0b000010) !== 0) states.push("water_leakage");
            if ((value & 0b001000) !== 0) states.push(dualChannel ? "fail_safe_channel_1" : "fail_safe");
            if (dualChannel && (value & 0b010000) !== 0) states.push("water_shortage_channel_2");
            if (dualChannel && (value & 0b100000) !== 0) states.push("fail_safe_channel_2");
            return states;
        };

        // Generate all combinations from the defined state bits
        const allCombinations: string[] = ["normal"];
        for (let i = 0b0001; i <= maxMask; i++) {
            const state = getValveAbnormalStates(i).join(",");
            if (state && !allCombinations.includes(state)) {
                allCombinations.push(state);
            }
        }

        const exposes = [e.enum("valve_abnormal_state", ea.STATE, allCombinations).withDescription("Valve abnormal state")];

        const fromZigbee: Fz.Converter<"customClusterEwelink", SonoffSwvzn, ["attributeReport", "readResponse"]>[] = [
            {
                cluster: "customClusterEwelink",
                type: ["attributeReport", "readResponse"],
                convert: (model, msg, publish, options, meta) => {
                    if (msg.data.valveAbnormalState === undefined) return;

                    const value = msg.data.valveAbnormalState;
                    utils.assertNumber(value);

                    if (value === 0b0000) {
                        return {valve_abnormal_state: "normal"};
                    }

                    const states = getValveAbnormalStates(value);

                    if (states.length === 0) return;

                    return {
                        valve_abnormal_state: states.join(","),
                    };
                },
            },
        ];

        return {
            exposes,
            fromZigbee,
            toZigbee: [],
            isModernExtend: true,
        };
    },
    manualDefaultSettings: (hasFlowMeter: boolean): ModernExtend => {
        const exposes: DefinitionExposesFunction = (device) => {
            const result: Expose[] = [
                e
                    .numeric("irrigation_duration", ea.STATE_SET)
                    .withValueMin(1)
                    .withValueMax(719)
                    .withUnit("min")
                    .withDescription("Default duration for manual irrigation")
                    .withCategory("config"),
            ];
            if (hasFlowMeter) {
                result.push(
                    e
                        .enum("irrigation_mode", ea.STATE_SET, ["duration", "capacity"])
                        .withDescription("Default mode for manual irrigation")
                        .withCategory("config"),
                    e
                        .numeric("irrigation_amount", ea.STATE_SET)
                        .withValueMin(0)
                        .withValueMax(10000)
                        .withDescription("Default manual irrigation amount")
                        .withCategory("config"),
                    e
                        .numeric("fail_safe", ea.STATE_SET)
                        .withValueMin(0)
                        .withValueMax(719)
                        .withUnit("min")
                        .withDescription("Manual irrigation safety timeout")
                        .withCategory("config"),
                );
                if (!(utils.isDummyDevice(device) || featureGates.swvzne_supports_unified_imperial_gallon(device as Zh.Device))) {
                    result.push(
                        e
                            .enum("irrigation_amount_unit", ea.STATE_SET, ["us_gallon", "liter"])
                            .withDescription("Default manual irrigation unit")
                            .withCategory("config"),
                    );
                }
            }
            return result;
        };

        const modeMap: {[key: string]: number} = {
            duration: 0,
            capacity: 1,
        };
        const modeMapReverse: {[key: number]: string} = {
            0: "duration",
            1: "capacity",
        };
        const scalarToCompositeKey: {[key: string]: string} = {
            irrigation_duration: "irrigation_duration",
            irrigation_mode: "irrigation_mode",
            irrigation_amount_unit: "irrigation_amount_unit",
            irrigation_amount: "irrigation_amount",
            fail_safe: "fail_safe",
        };
        const publishManualSettings = (settings: KeyValue): KeyValue => ({
            irrigation_duration: settings.irrigation_duration,
            ...(hasFlowMeter
                ? {
                      irrigation_mode: settings.irrigation_mode,
                      ...(settings.irrigation_amount_unit !== undefined ? {irrigation_amount_unit: settings.irrigation_amount_unit} : {}),
                      irrigation_amount: settings.irrigation_amount,
                      ...(settings.irrigation_amount_real_liter !== undefined
                          ? {irrigation_amount_real_liter: settings.irrigation_amount_real_liter}
                          : {}),
                      fail_safe: settings.fail_safe,
                  }
                : {}),
        });

        const fromZigbee: Fz.Converter<"customClusterEwelink", SonoffSwvzn, ["attributeReport", "readResponse"]>[] = [
            {
                cluster: "customClusterEwelink",
                type: ["attributeReport", "readResponse"],
                convert: (model, msg, publish, options, meta) => {
                    if (!msg.data.manualDefaultSettings) return;

                    const array = new Uint8Array(msg.data.manualDefaultSettings);
                    if (array.length < 12) {
                        logger.error(`manualDefaultSettings invalid length=${array.length}, expected>=12`, NS);
                        return;
                    }
                    const mode = array[0];
                    const totalDuration = (array[1] << 8) | array[2];
                    const irrigationDuration = (array[3] << 8) | array[4];
                    const capacityUnit = array[7];
                    const irrigationVolume = (array[8] << 8) | array[9];
                    const safetyTimeoutLimit = (array[10] << 8) | array[11];

                    const manualDefaultSettings: KeyValue = {
                        irrigation_duration: irrigationDuration || totalDuration,
                    };

                    if (hasFlowMeter) {
                        manualDefaultSettings.irrigation_mode = modeMapReverse[mode] ?? "duration";
                        const irrigationAmountUnit = SWVZNEIrrigationAmountUnitFromDeviceCode(capacityUnit, meta.device);
                        if (irrigationAmountUnit) {
                            manualDefaultSettings.irrigation_amount_unit = irrigationAmountUnit;
                        }
                        const waterFlowUnit = SWVZNENormalizeWaterFlowUnit(meta.state.water_flow_unit);
                        const irrigationAmountLiters = irrigationAmountUnit && irrigationVolume * SWVZNELitersPerWaterFlowUnit[irrigationAmountUnit];
                        manualDefaultSettings.irrigation_amount =
                            irrigationAmountLiters !== undefined && waterFlowUnit
                                ? Math.round(irrigationAmountLiters / SWVZNELitersPerWaterFlowUnit[waterFlowUnit])
                                : irrigationVolume;
                        if (featureGates.swvzne_supports_unified_imperial_gallon(meta.device) && irrigationAmountLiters !== undefined) {
                            manualDefaultSettings.irrigation_amount_real_liter = irrigationAmountLiters;
                        }
                        manualDefaultSettings.fail_safe = safetyTimeoutLimit;
                    }

                    if (featureGates.swvzne_supports_unified_imperial_gallon(meta.device)) {
                        delete manualDefaultSettings.irrigation_amount_unit;
                    }
                    return publishManualSettings(manualDefaultSettings);
                },
            },
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: hasFlowMeter ? Object.keys(scalarToCompositeKey) : ["irrigation_duration"],
                convertSet: async (entity, key, value, meta) => {
                    const partialValue: KeyValue = {};
                    partialValue[scalarToCompositeKey[key]] = value;

                    const manualAmountUnit = featureGates.swvzne_supports_unified_imperial_gallon(meta.device)
                        ? meta.state.water_flow_unit
                        : meta.state.irrigation_amount_unit;
                    const current: KeyValue = {
                        irrigation_duration: meta.state.irrigation_duration ?? 10,
                        irrigation_mode: meta.state.irrigation_mode ?? "duration",
                        irrigation_amount_unit: manualAmountUnit ?? "liter",
                        irrigation_amount: meta.state.irrigation_amount ?? 0,
                        fail_safe: meta.state.fail_safe ?? 0,
                    };
                    const nextValue = {...current, ...partialValue};

                    if (hasFlowMeter && (typeof nextValue.irrigation_mode !== "string" || modeMap[nextValue.irrigation_mode] === undefined)) {
                        logger.error("irrigation_mode invalid value, expected one of: duration, capacity.", NS);
                        return;
                    }
                    let capacityUnit = SWVZNELegacyIrrigationAmountUnitCodeByName.liter;
                    if (hasFlowMeter) {
                        const parsedCapacityUnit = SWVZNEIrrigationAmountUnitToDeviceCode(nextValue.irrigation_amount_unit ?? "liter", meta.device);
                        if (parsedCapacityUnit === undefined) {
                            logger.error("irrigation_amount_unit invalid value, expected one of: us_gallon, liter.", NS);
                            return;
                        }
                        capacityUnit = parsedCapacityUnit;
                    }

                    const parseRequiredInt = (fieldName: string): number | undefined => {
                        const parsed = Number(nextValue[fieldName]);
                        if (!Number.isInteger(parsed)) {
                            logger.error(`manual irrigation setting ${fieldName} expected integer.`, NS);
                            return;
                        }
                        return parsed;
                    };

                    const irrigationDuration = parseRequiredInt("irrigation_duration");
                    const irrigationInterval = 10;
                    const irrigationVolume = hasFlowMeter ? parseRequiredInt("irrigation_amount") : 10;
                    const safetyTimeoutLimit = hasFlowMeter ? parseRequiredInt("fail_safe") : 10;
                    if (irrigationDuration === undefined || irrigationVolume === undefined || safetyTimeoutLimit === undefined) {
                        return;
                    }

                    const mode = hasFlowMeter ? modeMap[String(nextValue.irrigation_mode)] : modeMap.duration;

                    const array = new Uint8Array(12);
                    array[0] = mode;
                    array[1] = (irrigationDuration >> 8) & 0xff;
                    array[2] = irrigationDuration & 0xff;
                    array[3] = (irrigationDuration >> 8) & 0xff;
                    array[4] = irrigationDuration & 0xff;
                    array[5] = (irrigationInterval >> 8) & 0xff;
                    array[6] = irrigationInterval & 0xff;
                    array[7] = capacityUnit;
                    array[8] = (irrigationVolume >> 8) & 0xff;
                    array[9] = irrigationVolume & 0xff;
                    array[10] = (safetyTimeoutLimit >> 8) & 0xff;
                    array[11] = safetyTimeoutLimit & 0xff;

                    await entity.write(
                        "customClusterEwelink",
                        {
                            [0x501d]: {
                                value: {
                                    elementType: 0x20,
                                    elements: array,
                                },
                                type: 0x48,
                            },
                        },
                        utils.getOptions(meta.mapped, entity),
                    );

                    const state = {...nextValue};
                    if (featureGates.swvzne_supports_unified_imperial_gallon(meta.device)) {
                        const irrigationAmountUnit = SWVZNEIrrigationAmountUnitFromDeviceCode(capacityUnit, meta.device);
                        if (hasFlowMeter && irrigationAmountUnit) {
                            state.irrigation_amount_real_liter = irrigationVolume * SWVZNELitersPerWaterFlowUnit[irrigationAmountUnit];
                        }
                        delete state.irrigation_amount_unit;
                    }
                    return {state: publishManualSettings(state)};
                },
                convertGet: async (entity, key, meta) => {
                    await entity.read<"customClusterEwelink", SonoffSwvzn>("customClusterEwelink", ["manualDefaultSettings"]);
                },
            },
        ];

        return {
            exposes: [exposes],
            fromZigbee,
            toZigbee,
            isModernExtend: true,
        };
    },
    seasonalWateringAdjustment: (): ModernExtend => {
        const months = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

        let exposesComposite = e
            .composite("seasonal_watering_adjustment", "seasonal_watering_adjustment", ea.ALL)
            .withDescription("Monthly watering adjustment multiplier (1.0 = 100%, 2.0 = 200%)");

        for (const month of months) {
            exposesComposite = exposesComposite.withFeature(
                e.numeric(month, ea.ALL).withValueMin(0.1).withValueMax(2).withValueStep(0.1).withDescription(`Adjustment multiplier for ${month}`),
            );
        }

        const fromZigbee: Fz.Converter<"customClusterEwelink", SonoffSwvzn, ["attributeReport", "readResponse"]>[] = [
            {
                cluster: "customClusterEwelink",
                type: ["attributeReport", "readResponse"],
                convert: (model, msg, publish, options, meta) => {
                    if (!msg.data.seasonalWateringAdjustment) return;

                    const array = new Uint8Array(msg.data.seasonalWateringAdjustment);
                    if (array.length < 12) {
                        logger.error(`seasonalWateringAdjustment invalid length=${array.length}, expected>=12`, NS);
                        return;
                    }
                    const result: {[key: string]: number} = {};

                    for (let i = 0; i < 12; i++) {
                        result[months[i]] = array[i] / 10;
                    }

                    return {
                        seasonal_watering_adjustment: result,
                    };
                },
            },
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: ["seasonal_watering_adjustment"],
                convertSet: async (entity, key, value, meta) => {
                    utils.assertObject(value, key);

                    const array = new Uint8Array(12);
                    for (let i = 0; i < 12; i++) {
                        const rawMonthValue = Number(value[months[i]]);
                        const monthValue = Number.isFinite(rawMonthValue) ? rawMonthValue : 1;
                        const boundedMonthValue = Math.min(2, Math.max(0.1, monthValue));
                        array[i] = Math.round(boundedMonthValue * 10);
                    }

                    await entity.write(
                        "customClusterEwelink",
                        {
                            [0x501e]: {
                                value: {
                                    elementType: 0x20,
                                    elements: array,
                                },
                                type: 0x48,
                            },
                        },
                        utils.getOptions(meta.mapped, entity),
                    );

                    return {
                        state: {
                            [key]: value,
                        },
                    };
                },
                convertGet: async (entity, key, meta) => {
                    await entity.read<"customClusterEwelink", SonoffSwvzn>("customClusterEwelink", ["seasonalWateringAdjustment"]);
                },
            },
        ];

        return {
            exposes: [exposesComposite],
            fromZigbee,
            toZigbee,
            isModernExtend: true,
        };
    },
    irrigationScheduleStatus: (hasFlowMeter: boolean, endpointNames?: string[]): ModernExtend => {
        const expose: DefinitionExposesFunction = (device) => {
            const baseExpose = e
                .composite("irrigation_schedule_status", "irrigation_schedule_status", ea.STATE_GET)
                .withDescription("Irrigation schedule execution status")
                .withFeature(e.enum("schedule_status", ea.STATE, ["start", "end", "running", "standby"]).withDescription("Schedule status"))
                .withFeature(e.numeric("schedule_index", ea.STATE).withDescription("Schedule index"))
                .withFeature(e.enum("schedule_type", ea.STATE, ["automatic", "manual"]).withDescription("Schedule type"))
                .withFeature(
                    e
                        .enum(
                            "irrigation_mode",
                            ea.STATE,
                            hasFlowMeter ? ["duration", "capacity", "duration_with_interval"] : ["duration", "duration_with_interval"],
                        )
                        .withDescription("Irrigation mode"),
                )
                .withFeature(e.text("start_time", ea.STATE).withDescription("Schedule start time"))
                .withFeature(e.text("expected_end_time", ea.STATE).withDescription("Expected end time"))
                .withFeature(e.text("actual_end_time", ea.STATE).withDescription("Actual end time"));
            if (hasFlowMeter) {
                const unitValues =
                    utils.isDummyDevice(device) || featureGates.swvzne_supports_unified_imperial_gallon(device as Zh.Device)
                        ? ["us_gallon", "liter", "imperial_gallon"]
                        : ["us_gallon", "liter"];
                baseExpose.withFeature(e.enum("irrigation_amount_unit", ea.STATE, unitValues).withDescription("Irrigation amount unit"));
                baseExpose
                    .withFeature(e.numeric("expected_irrigation_amount", ea.STATE).withDescription("Expected irrigation amount"))
                    .withFeature(e.numeric("actual_irrigation_amount", ea.STATE).withDescription("Actual irrigation amount"));
            }
            const sessionVolumeExpose = e
                .numeric("actual_irrigation_amount", ea.STATE)
                .withUnit("L")
                .withDescription("Water volume reported for the current irrigation session; resets at session start");
            return [
                ...exposeCompositeEndpoints(baseExpose, endpointNames),
                ...(hasFlowMeter
                    ? endpointNames
                        ? endpointNames.map((endpoint) => sessionVolumeExpose.clone().withEndpoint(endpoint))
                        : [sessionVolumeExpose]
                    : []),
            ];
        };

        const scheduleStatusMap = {
            start: 0x00,
            end: 0x01,
            running: 0x02,
            standby: 0x03,
        };

        const scheduleStatusMapReverse: {[key: number]: string} = {
            [0x00]: "start",
            [0x01]: "end",
            [0x02]: "running",
            [0x03]: "standby",
        };

        const modeMap: {[key: number]: string} = {
            [0x00]: "duration",
            [0x01]: "capacity",
            [0x02]: "duration_with_interval",
        };

        const scheduleTypeMap: {[key: number]: string} = {
            [0x00]: "automatic",
            [0x01]: "manual",
        };

        const fromZigbee: Fz.Converter<"customClusterEwelink", SonoffSwvzn, ["attributeReport", "readResponse"]>[] = [
            {
                cluster: "customClusterEwelink",
                type: ["attributeReport", "readResponse"],
                convert: (model, msg, publish, options, meta) => {
                    if (!msg.data.irrigationScheduleStatus) return;

                    if (endpointNames) {
                        const endpointName = utils.getKey(model.endpoint?.(meta.device) ?? {}, msg.endpoint.ID);
                        if (!endpointName || !endpointNames.includes(endpointName)) return;
                    }

                    const property = utils.postfixWithEndpointName("irrigation_schedule_status", msg, model, meta);
                    const amountProperty = utils.postfixWithEndpointName("actual_irrigation_amount", msg, model, meta);

                    const array = new Uint8Array(msg.data.irrigationScheduleStatus);
                    const scheduleStatus = array[0];
                    const scheduleIndex = array[1];
                    const isStartOrStandby = scheduleStatus === scheduleStatusMap.start || scheduleStatus === scheduleStatusMap.standby;
                    const scheduleType = scheduleTypeMap[array[2]];
                    const scheduleMode = array[3];
                    const offsetSeconds = getRuntimeLocalOffsetSeconds(Math.floor(Date.now() / 1000));
                    const toIsoString = (deviceSeconds: number): string => {
                        const utcSeconds = deviceLocal2000ToUTCSeconds(deviceSeconds, offsetSeconds);
                        return formatUtcSecondsToIsoWithOffset(utcSeconds, offsetSeconds);
                    };

                    // Start or Standby: 15 bytes
                    if (isStartOrStandby) {
                        const minLength = 15;
                        if (array.length < minLength) {
                            logger.error(`irrigationScheduleStatus invalid length=${array.length}, expected>=${minLength} for start/standby`, NS);
                            return;
                        }

                        const expectedStartTime = (array[4] << 24) | (array[5] << 16) | (array[6] << 8) | array[7];
                        const expectedEndTime = (array[8] << 24) | (array[9] << 16) | (array[10] << 8) | array[11];
                        const volumeUnit = array[12];
                        const expectedVolume = (array[13] << 8) | array[14];
                        const irrigationAmountUnit = SWVZNEIrrigationAmountUnitFromDeviceCode(volumeUnit, meta.device);

                        return {
                            ...(hasFlowMeter ? {[amountProperty]: null} : {}),
                            [property]: {
                                schedule_status: scheduleStatusMapReverse[scheduleStatus],
                                schedule_index: scheduleIndex,
                                ...(scheduleType ? {schedule_type: scheduleType} : {}),
                                irrigation_mode: hasFlowMeter
                                    ? (modeMap[scheduleMode] ?? "duration")
                                    : modeMap[scheduleMode] === "duration_with_interval"
                                      ? "duration_with_interval"
                                      : "duration",
                                start_time: toIsoString(expectedStartTime),
                                expected_end_time: toIsoString(expectedEndTime),
                                actual_end_time: null,
                                ...(hasFlowMeter
                                    ? {
                                          ...(irrigationAmountUnit ? {irrigation_amount_unit: irrigationAmountUnit} : {}),
                                          expected_irrigation_amount: expectedVolume,
                                          actual_irrigation_amount: null,
                                      }
                                    : {}),
                            },
                        };
                    }

                    // End or Running: 21 bytes
                    if (scheduleStatus === scheduleStatusMap.end || scheduleStatus === scheduleStatusMap.running) {
                        const minLength = 21;
                        if (array.length < minLength) {
                            logger.error(`irrigationScheduleStatus invalid length=${array.length}, expected>=${minLength} for end/running`, NS);
                            return;
                        }

                        const expectedStartTime = (array[4] << 24) | (array[5] << 16) | (array[6] << 8) | array[7];
                        const expectedEndTime = (array[8] << 24) | (array[9] << 16) | (array[10] << 8) | array[11];
                        const actualEndTime = (array[12] << 24) | (array[13] << 16) | (array[14] << 8) | array[15];
                        const volumeUnit = array[16];
                        const expectedVolume = (array[17] << 8) | array[18];
                        const actualVolume = (array[19] << 8) | array[20];
                        const irrigationAmountUnit = SWVZNEIrrigationAmountUnitFromDeviceCode(volumeUnit, meta.device);

                        return {
                            ...(hasFlowMeter
                                ? {[amountProperty]: irrigationAmountUnit ? actualVolume * SWVZNELitersPerWaterFlowUnit[irrigationAmountUnit] : null}
                                : {}),
                            [property]: {
                                schedule_status: scheduleStatusMapReverse[scheduleStatus] ?? "end",
                                schedule_index: scheduleIndex,
                                ...(scheduleType ? {schedule_type: scheduleType} : {}),
                                irrigation_mode: hasFlowMeter
                                    ? (modeMap[scheduleMode] ?? "duration")
                                    : modeMap[scheduleMode] === "duration_with_interval"
                                      ? "duration_with_interval"
                                      : "duration",
                                start_time: toIsoString(expectedStartTime),
                                expected_end_time: toIsoString(expectedEndTime),
                                actual_end_time: toIsoString(actualEndTime),
                                ...(hasFlowMeter
                                    ? {
                                          ...(irrigationAmountUnit ? {irrigation_amount_unit: irrigationAmountUnit} : {}),
                                          expected_irrigation_amount: expectedVolume,
                                          actual_irrigation_amount: actualVolume,
                                      }
                                    : {}),
                            },
                        };
                    }
                },
            },
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: ["irrigation_schedule_status"],
                endpoints: endpointNames,
                convertGet: async (entity, key, meta) => {
                    await utils
                        .determineEndpoint(entity, meta, "customClusterEwelink")
                        .read<"customClusterEwelink", SonoffSwvzn>("customClusterEwelink", ["irrigationScheduleStatus"]);
                },
            },
        ];

        return {
            exposes: [expose],
            fromZigbee,
            toZigbee,
            isModernExtend: true,
        };
    },
    valveAlarmSettings: (): ModernExtend => {
        const exposes = e
            .composite("valve_alarm_settings", "valve_alarm_settings", ea.ALL)
            .withDescription("Valve alarm settings")
            .withFeature(e.binary("enable_alarm_water_shortage", ea.ALL, true, false).withDescription("Water shortage alarm"))
            .withFeature(e.binary("enable_alarm_water_leak", ea.ALL, true, false).withDescription("Water leak alarm"))
            .withFeature(e.binary("enable_water_shortage_auto_close", ea.ALL, true, false).withDescription("Auto close valve on water shortage"))
            .withFeature(
                e
                    .numeric("alarm_water_shortage_duration", ea.ALL)
                    .withValueMin(1)
                    .withValueMax(10)
                    .withUnit("min")
                    .withDescription("Water shortage trigger alarm duration"),
            )
            .withFeature(
                e
                    .numeric("alarm_water_leak_duration", ea.ALL)
                    .withValueMin(1)
                    .withValueMax(3)
                    .withUnit("min")
                    .withDescription("Water leak trigger alarm duration"),
            );

        const fromZigbee: Fz.Converter<"customClusterEwelink", SonoffSwvzn, ["attributeReport", "readResponse"]>[] = [
            {
                cluster: "customClusterEwelink",
                type: ["attributeReport", "readResponse"],
                convert: (model, msg, publish, options, meta) => {
                    if (!msg.data.valveAlarmSettings) return;

                    const array = new Uint8Array(msg.data.valveAlarmSettings);
                    if (array.length < 4) {
                        logger.error(`valveAlarmSettings invalid length=${array.length}, expected>=4`, NS);
                        return;
                    }
                    const enableBits = array[0];

                    return {
                        valve_alarm_settings: {
                            enable_alarm_water_shortage: !!(enableBits & 0b00001),
                            enable_alarm_water_leak: !!(enableBits & 0b00010),
                            enable_water_shortage_auto_close: !!(enableBits & 0b01000),
                            alarm_water_shortage_duration: array[1],
                            alarm_water_leak_duration: array[2],
                        },
                    };
                },
            },
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: ["valve_alarm_settings"],
                convertSet: async (entity, key, value, meta) => {
                    utils.assertObject(value, key);
                    const state = {
                        enable_alarm_water_shortage: !!value.enable_alarm_water_shortage,
                        enable_alarm_water_leak: !!value.enable_alarm_water_leak,
                        enable_water_shortage_auto_close: !!value.enable_water_shortage_auto_close,
                        alarm_water_shortage_duration: Number(value.alarm_water_shortage_duration) || 0,
                        alarm_water_leak_duration: Number(value.alarm_water_leak_duration) || 0,
                    };

                    let enableBits = 0;
                    if (state.enable_alarm_water_shortage) enableBits |= 0b00001;
                    if (state.enable_alarm_water_leak) enableBits |= 0b00010;
                    if (state.enable_water_shortage_auto_close) enableBits |= 0b01000;

                    const array = new Uint8Array(4);
                    array[0] = enableBits;
                    array[1] = state.alarm_water_shortage_duration;
                    array[2] = state.alarm_water_leak_duration;
                    array[3] = 0;

                    await entity.write(
                        "customClusterEwelink",
                        {
                            [0x5020]: {
                                value: {
                                    elementType: 0x20,
                                    elements: array,
                                },
                                type: 0x48,
                            },
                        },
                        utils.getOptions(meta.mapped, entity),
                    );

                    return {
                        state: {
                            [key]: state,
                        },
                    };
                },
                convertGet: async (entity, key, meta) => {
                    await entity.read<"customClusterEwelink", SonoffSwvzn>("customClusterEwelink", ["valveAlarmSettings"]);
                },
            },
        ];

        return {
            exposes: [exposes],
            fromZigbee,
            toZigbee,
            isModernExtend: true,
        };
    },
    waterFlowUnit: (): ModernExtend => {
        const expose: DefinitionExposesFunction = (device) =>
            utils.isDummyDevice(device) || featureGates.swvzne_supports_unified_imperial_gallon(device as Zh.Device)
                ? [
                      e
                          .enum("water_flow_unit", ea.ALL, ["liter", "us_gallon", "imperial_gallon"])
                          .withDescription("Unified water flow unit")
                          .withCategory("config"),
                  ]
                : [];

        const fromZigbee: Fz.Converter<"customClusterEwelink", SonoffSwvzn, ["attributeReport", "readResponse"]>[] = [
            {
                cluster: "customClusterEwelink",
                type: ["attributeReport", "readResponse"],
                convert: (model, msg, publish, options, meta) => {
                    if (msg.data.unitOfWaterFlow === undefined) return;
                    const value = msg.data.unitOfWaterFlow;
                    utils.assertNumber(value);
                    const waterFlowUnit = SWVZNEUnifiedWaterFlowUnitByCode[value];
                    if (!waterFlowUnit) return;
                    const amount = meta.state.irrigation_amount;
                    const amountRealLiters = meta.state.irrigation_amount_real_liter;
                    let manualAmount: number | undefined;
                    let manualAmountRealLiters: number | undefined;
                    const legacyAmountUnit = meta.state.irrigation_amount_unit;
                    let clearLegacyAmountUnit = false;
                    if (typeof amount === "number") {
                        const sourceUnit = SWVZNENormalizeWaterFlowUnit(legacyAmountUnit ?? meta.state.water_flow_unit);
                        if (sourceUnit && sourceUnit !== waterFlowUnit) {
                            const irrigationAmountLiters =
                                typeof amountRealLiters === "number" ? amountRealLiters : amount * SWVZNELitersPerWaterFlowUnit[sourceUnit];
                            manualAmount = Math.round(irrigationAmountLiters / SWVZNELitersPerWaterFlowUnit[waterFlowUnit]);
                            manualAmountRealLiters = irrigationAmountLiters;
                            clearLegacyAmountUnit = legacyAmountUnit !== undefined;
                        }
                    }
                    return {
                        water_flow_unit: waterFlowUnit,
                        ...(manualAmount !== undefined ? {irrigation_amount: manualAmount} : {}),
                        ...(manualAmountRealLiters !== undefined ? {irrigation_amount_real_liter: manualAmountRealLiters} : {}),
                        ...(clearLegacyAmountUnit ? {irrigation_amount_unit: null} : {}),
                    };
                },
            },
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: ["water_flow_unit"],
                convertSet: async (entity, key, value, meta) => {
                    const device = meta.device;
                    if (!device) {
                        logger.error("water_flow_unit cannot be set: meta.device is undefined", NS);
                        return;
                    }
                    if (!featureGates.swvzne_supports_unified_imperial_gallon(device)) {
                        const minVersion = device.modelID === "SWV-ZF2" ? "1.0.9" : "1.1.0";
                        logger.warning(`water_flow_unit is only supported by SWV firmware >= ${minVersion}, skip writing unitOfWaterFlow.`, NS);
                        return;
                    }
                    const normalizedUnit = SWVZNENormalizeWaterFlowUnit(value);
                    if (!normalizedUnit) {
                        logger.error("water_flow_unit invalid value, expected one of: liter, us_gallon, imperial_gallon.", NS);
                        return;
                    }
                    const waterFlowUnitCode = SWVZNEUnifiedWaterFlowUnitCodeByName[normalizedUnit];
                    await entity.write<"customClusterEwelink", SonoffSwvzn>(
                        "customClusterEwelink",
                        {unitOfWaterFlow: waterFlowUnitCode},
                        utils.getOptions(meta.mapped, entity),
                    );
                    const amount = meta.state.irrigation_amount;
                    const amountRealLiters = meta.state.irrigation_amount_real_liter;
                    let manualAmount: number | undefined;
                    let manualAmountRealLiters: number | undefined;
                    const legacyAmountUnit = meta.state.irrigation_amount_unit;
                    let clearLegacyAmountUnit = false;
                    if (typeof amount === "number") {
                        const sourceUnit = SWVZNENormalizeWaterFlowUnit(legacyAmountUnit ?? meta.state.water_flow_unit);
                        if (sourceUnit && sourceUnit !== normalizedUnit) {
                            const irrigationAmountLiters =
                                typeof amountRealLiters === "number" ? amountRealLiters : amount * SWVZNELitersPerWaterFlowUnit[sourceUnit];
                            manualAmount = Math.round(irrigationAmountLiters / SWVZNELitersPerWaterFlowUnit[normalizedUnit]);
                            manualAmountRealLiters = irrigationAmountLiters;
                            clearLegacyAmountUnit = legacyAmountUnit !== undefined;
                        }
                    }
                    return {
                        state: {
                            water_flow_unit: normalizedUnit,
                            ...(manualAmount !== undefined ? {irrigation_amount: manualAmount} : {}),
                            ...(manualAmountRealLiters !== undefined ? {irrigation_amount_real_liter: manualAmountRealLiters} : {}),
                            ...(clearLegacyAmountUnit ? {irrigation_amount_unit: null} : {}),
                        },
                    };
                },
                convertGet: async (entity, key, meta) => {
                    if (!featureGates.swvzne_supports_unified_imperial_gallon(meta.device)) return;
                    await entity.read<"customClusterEwelink", SonoffSwvzn>("customClusterEwelink", ["unitOfWaterFlow"]);
                },
            },
        ];

        return {
            exposes: [expose],
            fromZigbee,
            toZigbee,
            isModernExtend: true,
        };
    },
    readSWVZFRecord: (hasFlowMeter: boolean, dualChannel = false): ModernExtend => {
        const channelCount = dualChannel ? 2 : 1;
        const clusterName = "customClusterEwelink";
        const commandName = "readRecord";
        const exposes = [
            e.text("24_hours_records", ea.STATE),
            e.text("30_days_records", ea.STATE),
            e.text("180_days_records", ea.STATE),
            e
                .composite("read_swvzf_records", "read_swvzf_records", ea.STATE_SET)
                .withDescription(
                    hasFlowMeter
                        ? "Read irrigation water volume and duration in the past 24 hours, 30 days, and 6 months."
                        : "Read irrigation duration in the past 24 hours, 30 days, and 6 months.",
                )
                .withFeature(e.enum("type", ea.SET, ["24_hours", "30_days", "6_months"]).withDescription("Reading type"))
                .withFeature(e.text("time_start", ea.SET).withDescription("Start time in ISO format with timezone (e.g. YYYY-MM-DDTHH:mm:ss+08:00)"))
                .withFeature(e.text("time_end", ea.SET).withDescription("End time in ISO format with timezone (e.g. YYYY-MM-DDTHH:mm:ss+08:00)"))
                .withLabel("Read irrigation history"),
        ];

        const normalizeUtcEpochSeconds = (input: unknown, label: string): number | undefined => {
            if (typeof input !== "string") {
                logger.error(`read_swvzf_records invalid ${label}: expected ISO 8601 string.`, NS);
                return;
            }
            const seconds = parseIsoWithOffsetToUtcSeconds(input);
            if (seconds === undefined) {
                logger.error(`read_swvzf_records invalid ${label}: expected ISO 8601 datetime with timezone offset (Z or ±HH:mm).`, NS);
                return;
            }
            return seconds;
        };

        const parseHistoryRecords = (
            mode: "24_hours" | "30_days" | "6_months",
            recordData: number[],
            args: {startSec: number; dayOffset?: number; offsetSeconds: number},
        ): SonoffSwvHistoryRecord[] => {
            const records: SonoffSwvHistoryRecord[] = [];
            const recordByteLength = mode === "24_hours" ? 3 : 5;
            const intervalByteLength = recordByteLength * channelCount;
            const count = Math.floor(recordData.length / intervalByteLength);
            const startSec = args.startSec;
            const dayOffset = args.dayOffset ?? 0;
            const createHistoryRecord = (duration: number, start: string, end: string, volume: number, channel?: string): SonoffSwvHistoryRecord => {
                const record: SonoffSwvHistoryRecord = {duration, start, end};
                if (channel) {
                    record.channel = channel;
                }
                if (hasFlowMeter) {
                    record.volume = volume;
                }
                return record;
            };

            if (mode === "24_hours") {
                let startMs = startSec * 1000;
                for (let i = 0; i < count; i++) {
                    const endMs = startMs + 3600 * 1000;
                    const start = formatUtcSecondsToIsoWithOffset(Math.floor(startMs / 1000), args.offsetSeconds);
                    const end = formatUtcSecondsToIsoWithOffset(Math.floor(endMs / 1000), args.offsetSeconds);

                    if (channelCount === 1) {
                        const index = i * 3;
                        const duration = recordData[index];
                        const volume = (recordData[index + 1] << 8) + recordData[index + 2];
                        records.push(createHistoryRecord(duration, start, end, volume));
                    } else if (channelCount === 2) {
                        const channel1Index = i * intervalByteLength;
                        const channel1Duration = recordData[channel1Index];
                        const channel1Volume = (recordData[channel1Index + 1] << 8) + recordData[channel1Index + 2];
                        records.push(createHistoryRecord(channel1Duration, start, end, channel1Volume, "1"));

                        const channel2Index = channel1Index + recordByteLength;
                        const channel2Duration = recordData[channel2Index];
                        const channel2Volume = (recordData[channel2Index + 1] << 8) + recordData[channel2Index + 2];
                        records.push(createHistoryRecord(channel2Duration, start, end, channel2Volume, "2"));
                    }

                    startMs = endMs;
                }
                return records;
            }

            if (mode === "30_days") {
                let startMs = (startSec + dayOffset * 86400) * 1000;
                for (let i = 0; i < count; i++) {
                    const endMs = startMs + 86400 * 1000;
                    const start = formatUtcSecondsToIsoWithOffset(Math.floor(startMs / 1000), args.offsetSeconds);
                    const end = formatUtcSecondsToIsoWithOffset(Math.floor(endMs / 1000), args.offsetSeconds);

                    if (channelCount === 1) {
                        const index = i * 5;
                        const duration = (recordData[index] << 8) + recordData[index + 1];
                        const volume = (recordData[index + 2] << 16) + (recordData[index + 3] << 8) + recordData[index + 4];
                        records.push(createHistoryRecord(duration, start, end, volume));
                    } else if (channelCount === 2) {
                        const channel1Index = i * intervalByteLength;
                        const channel1Duration = (recordData[channel1Index] << 8) + recordData[channel1Index + 1];
                        const channel1Volume =
                            (recordData[channel1Index + 2] << 16) + (recordData[channel1Index + 3] << 8) + recordData[channel1Index + 4];
                        records.push(createHistoryRecord(channel1Duration, start, end, channel1Volume, "1"));

                        const channel2Index = channel1Index + recordByteLength;
                        const channel2Duration = (recordData[channel2Index] << 8) + recordData[channel2Index + 1];
                        const channel2Volume =
                            (recordData[channel2Index + 2] << 16) + (recordData[channel2Index + 3] << 8) + recordData[channel2Index + 4];
                        records.push(createHistoryRecord(channel2Duration, start, end, channel2Volume, "2"));
                    }

                    startMs = endMs;
                }
                return records;
            }

            if (mode === "6_months") {
                let intervalStartSec = startSec;
                for (let i = 0; i < count; i++) {
                    const intervalEndSec = shiftUtcSecondsByOffsetMonths(intervalStartSec, 1, args.offsetSeconds);
                    const start = formatUtcSecondsToIsoWithOffset(intervalStartSec, args.offsetSeconds);
                    const end = formatUtcSecondsToIsoWithOffset(intervalEndSec, args.offsetSeconds);

                    if (channelCount === 1) {
                        const index = i * 5;
                        const duration = (recordData[index] << 8) + recordData[index + 1];
                        const volume = (recordData[index + 2] << 16) + (recordData[index + 3] << 8) + recordData[index + 4];
                        records.push(createHistoryRecord(duration, start, end, volume));
                    } else if (channelCount === 2) {
                        const channel1Index = i * intervalByteLength;
                        const channel1Duration = (recordData[channel1Index] << 8) + recordData[channel1Index + 1];
                        const channel1Volume =
                            (recordData[channel1Index + 2] << 16) + (recordData[channel1Index + 3] << 8) + recordData[channel1Index + 4];
                        records.push(createHistoryRecord(channel1Duration, start, end, channel1Volume, "1"));

                        const channel2Index = channel1Index + recordByteLength;
                        const channel2Duration = (recordData[channel2Index] << 8) + recordData[channel2Index + 1];
                        const channel2Volume =
                            (recordData[channel2Index + 2] << 16) + (recordData[channel2Index + 3] << 8) + recordData[channel2Index + 4];
                        records.push(createHistoryRecord(channel2Duration, start, end, channel2Volume, "2"));
                    }

                    intervalStartSec = intervalEndSec;
                }
                return records;
            }

            return records;
        };

        const cacheMultiPacketRecords = (
            ieeeAddr: string,
            recordIndex: number,
            records: SonoffSwvHistoryRecord[],
            expectedPacketCount: number,
            stateKey: "24_hours_records" | "30_days_records",
            subCmd: number,
            now: number,
        ): KeyValueAny | undefined => {
            const oldCache = swvzfRespCache[ieeeAddr];
            const isCacheExpire = !oldCache || now - oldCache.updatedAt > swvzfCacheExpireTime;
            const newCache = isCacheExpire ? {packets: {}, updatedAt: now} : oldCache;
            newCache.packets[recordIndex] = records;
            newCache.updatedAt = now;
            swvzfRespCache[ieeeAddr] = newCache;

            const hasAll = Array.from({length: expectedPacketCount}).every((_, index) => newCache.packets[index] !== undefined);
            if (!hasAll) return;

            const combined = Array.from({length: expectedPacketCount}, (_, index) => newCache.packets[index] ?? []).flat();
            delete swvzfRespCache[ieeeAddr];
            if (swvzfReqCache[ieeeAddr]) {
                delete swvzfReqCache[ieeeAddr][subCmd];
            }

            return {[stateKey]: combined};
        };

        const toZigbee: Tz.Converter[] = [
            {
                key: ["read_swvzf_records"],
                convertSet: async (entity, key, value, meta) => {
                    utils.assertObject(value, key);
                    const type = value?.type;
                    if (!["24_hours", "30_days", "6_months"].includes(type)) {
                        logger.error(`read_swvzf_records invalid type: ${type}`, NS);
                        return;
                    }
                    if (value?.time_start === undefined || value?.time_end === undefined) {
                        logger.error("read_swvzf_records requires time_start and time_end", NS);
                        return;
                    }

                    const startUtcSec = normalizeUtcEpochSeconds(value.time_start, "time_start");
                    const endUtcSec = normalizeUtcEpochSeconds(value.time_end, "time_end");
                    if (startUtcSec === undefined || endUtcSec === undefined) {
                        return;
                    }
                    const offsetSeconds = getRuntimeLocalOffsetSeconds(Math.floor(Date.now() / 1000));
                    const startDeviceSec = utcToDeviceLocal2000Seconds(startUtcSec, offsetSeconds);
                    const endDeviceSec = utcToDeviceLocal2000Seconds(endUtcSec, offsetSeconds);
                    if (startDeviceSec < 0 || startDeviceSec > 0xffffffff || endDeviceSec < 0 || endDeviceSec > 0xffffffff) {
                        logger.error("read_swvzf_records time range out of supported 2000-local uint32 range", NS);
                        return;
                    }
                    if (endDeviceSec < startDeviceSec) {
                        logger.error("read_swvzf_records time_end earlier than time_start", NS);
                        return;
                    }

                    let subCmd = 0x00;
                    if (type === "24_hours") subCmd = 0x00;
                    if (type === "30_days") subCmd = 0x01;
                    if (type === "6_months") subCmd = 0x02;

                    const payloadBuffer = Buffer.alloc(9);
                    payloadBuffer[0] = subCmd;
                    payloadBuffer.writeUInt32BE(startDeviceSec, 1);
                    payloadBuffer.writeUInt32BE(endDeviceSec, 5);
                    const payloadValue = Array.from(payloadBuffer);

                    const ieeeAddr = meta?.device?.ieeeAddr;
                    if (ieeeAddr) {
                        swvzfReqCache[ieeeAddr] = swvzfReqCache[ieeeAddr] ?? {};
                        swvzfReqCache[ieeeAddr][subCmd] = {
                            startDevice: startDeviceSec,
                            endDevice: endDeviceSec,
                            startUTC: startUtcSec,
                            endUTC: endUtcSec,
                            offsetSeconds,
                            updatedAt: Date.now(),
                        };

                        if (subCmd === 0x01 || (subCmd === 0x00 && channelCount === 2)) {
                            delete swvzfRespCache[ieeeAddr];
                        }
                    }

                    await entity.command<"customClusterEwelink", "readRecord", SonoffSwvzn>(
                        clusterName,
                        commandName,
                        {data: payloadValue},
                        {disableDefaultResponse: true},
                    );
                },
            },
        ];

        const fromZigbee: Fz.Converter<"customClusterEwelink", SonoffSwvzn, ["raw"]>[] = [
            {
                cluster: "customClusterEwelink",
                type: ["raw"],
                convert: (model, msg, publish, options, meta) => {
                    if (!(msg.data instanceof Buffer)) return;
                    const parsedRawCommand = parseSWVZFRawZclCommand(msg.data);
                    if (!parsedRawCommand) return;
                    if (parsedRawCommand.commandId !== 0x00) return;

                    const body = parsedRawCommand.payload;
                    if (body.length < 3) return;
                    const subCmd = body[0];
                    const status = body[1];
                    const recordIndex = body[2];
                    const payload = body.subarray(3);
                    const ieeeAddr = meta?.device?.ieeeAddr;

                    if (![0, 1, 2].includes(subCmd)) return;
                    if (status > 0x03) return;
                    if (status !== 0x00) {
                        if (ieeeAddr && subCmd === 1) {
                            delete swvzfRespCache[ieeeAddr];
                        }

                        let errorReason = "";
                        if (status === 0x01) errorReason = "timestamp_invalid";
                        else if (status === 0x02) errorReason = "watering_amount_invalid";
                        else if (status === 0x03) errorReason = "irrigation_duration_invalid";
                        logger.error(`readSWVZFRecord invalid status=${status}===${errorReason} subCmd=${subCmd} recordIndex=${recordIndex}`, NS);
                        return;
                    }

                    const now = Date.now();
                    if (ieeeAddr && swvzfReqCache[ieeeAddr]) {
                        const req = swvzfReqCache[ieeeAddr][subCmd];
                        if (req && now - req.updatedAt > swvzfCacheExpireTime) {
                            delete swvzfReqCache[ieeeAddr][subCmd];
                        }
                    }
                    const request = ieeeAddr ? swvzfReqCache[ieeeAddr]?.[subCmd] : undefined;
                    if (!request || typeof request.startUTC !== "number" || typeof request.endUTC !== "number") {
                        logger.error(`readSWVZFRecord missing request context for subCmd=${subCmd}; it may have timed out, please try again`, NS);
                        return;
                    }
                    const startSec = request.startUTC;

                    // 24 hours
                    if (subCmd === 0) {
                        const expectedPacketCount = channelCount === 2 ? 2 : 1;
                        const recordsPerPacket = channelCount === 2 ? 12 : 24;
                        const intervalByteLength = channelCount * 3;
                        if (recordIndex >= expectedPacketCount) return;

                        const rawRecordData = Array.from(payload);
                        const slicedRecordData = rawRecordData.slice(0, recordsPerPacket * intervalByteLength);
                        const alignedLength = slicedRecordData.length - (slicedRecordData.length % intervalByteLength);
                        const recordData = slicedRecordData.slice(0, alignedLength);
                        if (recordData.length < intervalByteLength) return;

                        const packetStartSec = channelCount === 2 ? startSec + recordIndex * recordsPerPacket * 3600 : startSec;
                        const value = parseHistoryRecords("24_hours", recordData, {
                            startSec: packetStartSec,
                            offsetSeconds: request.offsetSeconds,
                        });
                        if (channelCount === 2) {
                            if (!ieeeAddr) {
                                return {"24_hours_records": value};
                            }
                            return cacheMultiPacketRecords(ieeeAddr, recordIndex, value, expectedPacketCount, "24_hours_records", subCmd, now);
                        }

                        if (ieeeAddr && swvzfReqCache[ieeeAddr]) {
                            delete swvzfReqCache[ieeeAddr][subCmd];
                        }
                        return {"24_hours_records": value};
                    }

                    // 6 months
                    if (subCmd === 2) {
                        if (recordIndex !== 0) return;

                        const intervalByteLength = channelCount * 5;
                        const rawRecordData = Array.from(payload);
                        const slicedRecordData = rawRecordData.slice(0, 6 * intervalByteLength);
                        const alignedLength = slicedRecordData.length - (slicedRecordData.length % intervalByteLength);
                        const recordData = slicedRecordData.slice(0, alignedLength);
                        if (recordData.length < intervalByteLength) return;

                        const value = parseHistoryRecords("6_months", recordData, {
                            startSec,
                            offsetSeconds: request.offsetSeconds,
                        });
                        if (ieeeAddr && swvzfReqCache[ieeeAddr]) {
                            delete swvzfReqCache[ieeeAddr][subCmd];
                        }
                        return {"180_days_records": value};
                    }

                    // 30 days
                    if (subCmd === 1) {
                        if (payload.length === 0) return;

                        const dayCount = payload[0];

                        if (channelCount === 1) {
                            if (recordIndex > 2) return;

                            let parsedDayCount = 0;
                            let recordData: number[] = [];

                            if (recordIndex === 0 || recordIndex === 1) {
                                if (payload.length % 5 !== 0) {
                                    logger.info(`readSWVZFRecord invalid 30_days payloadLen=${payload.length} recordIndex=${recordIndex}`, NS);
                                    return;
                                }

                                parsedDayCount = Math.floor(payload.length / 5);
                                if (parsedDayCount !== 10) {
                                    logger.info(`readSWVZFRecord invalid fixed dayCount=${parsedDayCount} recordIndex=${recordIndex}`, NS);
                                    return;
                                }

                                recordData = Array.from(payload);
                            } else {
                                if ((payload.length - 1) % 5 !== 0) {
                                    logger.info(`readSWVZFRecord invalid 30_days payloadLen=${payload.length} recordIndex=2`, NS);
                                    return;
                                }

                                parsedDayCount = dayCount;
                                if (parsedDayCount < 8 || parsedDayCount > 11) {
                                    logger.info(`readSWVZFRecord invalid dayCount=${parsedDayCount} recordIndex=2`, NS);
                                    return;
                                }

                                const actualCount = Math.floor((payload.length - 1) / 5);
                                if (actualCount !== parsedDayCount) {
                                    logger.info(
                                        `readSWVZFRecord dayCount mismatch dayCount=${parsedDayCount} actualCount=${actualCount} recordIndex=2`,
                                        NS,
                                    );
                                    return;
                                }

                                recordData = Array.from(payload.subarray(1));
                            }

                            const dayOffset = recordIndex * 10;
                            const records = parseHistoryRecords("30_days", recordData, {
                                startSec,
                                dayOffset,
                                offsetSeconds: request.offsetSeconds,
                            });

                            if (!ieeeAddr) {
                                return {"30_days_records": records};
                            }

                            return cacheMultiPacketRecords(ieeeAddr, recordIndex, records, 3, "30_days_records", subCmd, now);
                        }

                        if (channelCount === 2) {
                            if (recordIndex > 4) return;

                            const intervalByteLength = channelCount * 5;
                            let parsedDayCount = 0;
                            let recordData: number[] = [];

                            if (recordIndex < 4) {
                                const expectedLength = 7 * intervalByteLength;
                                if (payload.length < expectedLength) {
                                    logger.info(`readSWVZFRecord invalid 30_days payloadLen=${payload.length} recordIndex=${recordIndex}`, NS);
                                    return;
                                }

                                parsedDayCount = 7;
                                recordData = Array.from(payload.subarray(0, expectedLength));
                            } else {
                                parsedDayCount = dayCount;
                                if (parsedDayCount < 0 || parsedDayCount > 3) {
                                    logger.info(`readSWVZFRecord invalid dayCount=${parsedDayCount} recordIndex=4`, NS);
                                    return;
                                }

                                const expectedLength = 1 + parsedDayCount * intervalByteLength;
                                if (payload.length < expectedLength) {
                                    logger.info(`readSWVZFRecord invalid 30_days payloadLen=${payload.length} recordIndex=4`, NS);
                                    return;
                                }

                                recordData = Array.from(payload.subarray(1, expectedLength));
                            }

                            const dayOffset = recordIndex * 7;
                            const records =
                                parsedDayCount === 0
                                    ? []
                                    : parseHistoryRecords("30_days", recordData, {
                                          startSec,
                                          dayOffset,
                                          offsetSeconds: request.offsetSeconds,
                                      });

                            if (!ieeeAddr) {
                                return {"30_days_records": records};
                            }

                            return cacheMultiPacketRecords(ieeeAddr, recordIndex, records, 5, "30_days_records", subCmd, now);
                        }
                    }
                },
            },
        ];

        return {
            exposes,
            fromZigbee,
            toZigbee,
            isModernExtend: true,
        };
    },
    irrigationPlanSettingsAndReport: (hasFlowMeter: boolean, endpointNames?: string[]): ModernExtend => {
        const clusterName = "customClusterEwelink";
        const commandId = {
            irrigationPlanSettings: 0x06,
            irrigationPlanReport: 0x09,
        };

        const loopTypeModeMapping: Record<number, "odd_days" | "even_days" | "day_interval" | "weekdays"> = {
            0: "odd_days",
            1: "even_days",
            2: "day_interval",
            3: "weekdays",
        };
        const loopTypeModeMappingReverse = {
            odd_days: 0,
            even_days: 1,
            day_interval: 2,
            weekdays: 3,
        };
        const irrigationModeMapping: Record<number, "duration" | "capacity" | "duration_with_interval"> = {
            0: "duration",
            1: "capacity",
            2: "duration_with_interval",
        };
        const irrigationModeMappingReverse = {
            duration: 0,
            capacity: 1,
            duration_with_interval: 2,
        };
        const loopTypeWeekDayBitMapping = {
            sunday: 0b0000001,
            monday: 0b0000010,
            tuesday: 0b0000100,
            wednesday: 0b0001000,
            thursday: 0b0010000,
            friday: 0b0100000,
            saturday: 0b1000000,
        } as const;

        type LoopTypeWeekDay = keyof typeof loopTypeWeekDayBitMapping;
        type LoopTypeWeekDays = {[K in LoopTypeWeekDay]: boolean};

        const loopTypeWeekDayNames = Object.keys(loopTypeWeekDayBitMapping) as LoopTypeWeekDay[];
        const decodeLoopTypeWeekDays = (mask: number): LoopTypeWeekDays => ({
            sunday: (mask & loopTypeWeekDayBitMapping.sunday) > 0,
            monday: (mask & loopTypeWeekDayBitMapping.monday) > 0,
            tuesday: (mask & loopTypeWeekDayBitMapping.tuesday) > 0,
            wednesday: (mask & loopTypeWeekDayBitMapping.wednesday) > 0,
            thursday: (mask & loopTypeWeekDayBitMapping.thursday) > 0,
            friday: (mask & loopTypeWeekDayBitMapping.friday) > 0,
            saturday: (mask & loopTypeWeekDayBitMapping.saturday) > 0,
        });

        const expose: DefinitionExposesFunction = (device) => {
            const irrigationPlanSettings = e
                .composite("irrigation_plan_settings", "irrigation_plan_settings", ea.STATE_SET)
                .withDescription("Set irrigation plan")
                .withFeature(e.numeric("plan_index", ea.SET).withValueMin(0).withValueMax(5).withDescription("Plan index"))
                .withFeature(e.binary("enable_state", ea.SET, true, false))
                .withFeature(e.enum("loop_type_mode", ea.SET, ["odd_days", "even_days", "day_interval", "weekdays"]))
                .withFeature(
                    e
                        .numeric("loop_type_interval_days", ea.SET)
                        .withValueMin(1)
                        .withValueMax(30)
                        .withDescription("Only effective when loop_type_mode is day_interval"),
                )
                .withFeature(
                    e
                        .composite("loop_type_week_days", "loop_type_week_days", ea.SET)
                        .withDescription("Only effective when loop_type_mode is weekdays")
                        .withFeature(e.binary("sunday", ea.SET, true, false))
                        .withFeature(e.binary("monday", ea.SET, true, false))
                        .withFeature(e.binary("tuesday", ea.SET, true, false))
                        .withFeature(e.binary("wednesday", ea.SET, true, false))
                        .withFeature(e.binary("thursday", ea.SET, true, false))
                        .withFeature(e.binary("friday", ea.SET, true, false))
                        .withFeature(e.binary("saturday", ea.SET, true, false)),
                )
                .withFeature(e.text("enable_date", ea.SET).withDescription("Enable date in local YYYY-MM-DD format."))
                .withFeature(e.text("start_time", ea.SET).withDescription("Start time in local HH:mm format (24-hour, zero-padded)."))
                .withFeature(
                    e.enum(
                        "irrigation_mode",
                        ea.SET,
                        hasFlowMeter ? ["duration", "capacity", "duration_with_interval"] : ["duration", "duration_with_interval"],
                    ),
                )
                .withFeature(e.numeric("irrigation_total_duration", ea.SET).withValueMin(0).withValueMax(719).withUnit("min"))
                .withFeature(e.numeric("irrigation_duration", ea.SET).withValueMin(1).withValueMax(60).withUnit("min"))
                .withFeature(e.numeric("interval_duration", ea.SET).withValueMin(1).withValueMax(60).withUnit("min"));
            if (hasFlowMeter) {
                if (!(utils.isDummyDevice(device) || featureGates.swvzne_supports_unified_imperial_gallon(device as Zh.Device))) {
                    irrigationPlanSettings.withFeature(e.enum("irrigation_amount_unit", ea.SET, ["us_gallon", "liter"]));
                }
                irrigationPlanSettings
                    .withFeature(e.numeric("irrigation_amount", ea.SET).withValueMin(1).withValueMax(10000))
                    .withFeature(e.numeric("fail_safe", ea.SET).withValueMin(0).withValueMax(719).withUnit("min"));
            }
            irrigationPlanSettings.withFeature(
                e.text("create_datetime", ea.SET).withDescription("Create datetime in ISO format with timezone (e.g. YYYY-MM-DDTHH:mm:ss+08:00)"),
            );

            const createIrrigationPlanReportExpose = (name: string, description: string): exposes.Composite => {
                const expose = e
                    .composite(name, name, ea.STATE)
                    .withDescription(description)
                    .withFeature(e.numeric("plan_index", ea.STATE))
                    .withFeature(e.binary("enable_state", ea.STATE, true, false))
                    .withFeature(e.enum("loop_type_mode", ea.STATE, ["odd_days", "even_days", "day_interval", "weekdays"]))
                    .withFeature(e.numeric("loop_type_interval_days", ea.STATE).withDescription("Effective when loop_type_mode is day_interval"))
                    .withFeature(
                        e
                            .composite("loop_type_week_days", "loop_type_week_days", ea.STATE)
                            .withDescription("Effective when loop_type_mode is weekdays")
                            .withFeature(e.binary("sunday", ea.STATE, true, false))
                            .withFeature(e.binary("monday", ea.STATE, true, false))
                            .withFeature(e.binary("tuesday", ea.STATE, true, false))
                            .withFeature(e.binary("wednesday", ea.STATE, true, false))
                            .withFeature(e.binary("thursday", ea.STATE, true, false))
                            .withFeature(e.binary("friday", ea.STATE, true, false))
                            .withFeature(e.binary("saturday", ea.STATE, true, false)),
                    )
                    .withFeature(e.text("enable_date", ea.STATE).withDescription("Enable date in local YYYY-MM-DD format (local day start)"))
                    .withFeature(e.text("start_time", ea.STATE).withDescription("Start time in local HH:mm format (24-hour)"))
                    .withFeature(
                        e.enum(
                            "irrigation_mode",
                            ea.STATE,
                            hasFlowMeter ? ["duration", "capacity", "duration_with_interval"] : ["duration", "duration_with_interval"],
                        ),
                    )
                    .withFeature(e.numeric("irrigation_total_duration", ea.STATE))
                    .withFeature(e.numeric("irrigation_duration", ea.STATE))
                    .withFeature(e.numeric("interval_duration", ea.STATE));
                if (hasFlowMeter) {
                    const unitValues =
                        utils.isDummyDevice(device) || featureGates.swvzne_supports_unified_imperial_gallon(device as Zh.Device)
                            ? ["us_gallon", "liter", "imperial_gallon"]
                            : ["us_gallon", "liter"];
                    expose.withFeature(e.enum("irrigation_amount_unit", ea.STATE, unitValues));
                    expose.withFeature(e.numeric("irrigation_amount", ea.STATE)).withFeature(e.numeric("fail_safe", ea.STATE));
                }
                return expose.withFeature(
                    e
                        .text("create_datetime", ea.STATE)
                        .withDescription("Create datetime in ISO format with timezone (e.g. YYYY-MM-DDTHH:mm:ss+08:00)"),
                );
            };

            const irrigationPlanReport = createIrrigationPlanReportExpose(
                "irrigation_plan_report",
                "Last irrigation plan report received from the device.",
            );
            const irrigationPlanSlotReports = Array.from({length: 6}, (_, planIndex) =>
                createIrrigationPlanReportExpose(
                    `irrigation_plan_report_${planIndex}`,
                    `Last report for irrigation plan slot ${planIndex} (read-only). The device sends all slots only when it joins the network, afterwards only the edited slot.`,
                ),
            );

            // The device reports all six slots when joining, then only the changed slot; the protocol has no per-slot query command.
            return [irrigationPlanSettings, irrigationPlanReport, ...irrigationPlanSlotReports].flatMap((expose) =>
                exposeCompositeEndpoints(expose, endpointNames),
            );
        };

        const fromZigbee: Fz.Converter<"customClusterEwelink", SonoffSwvzn, ["raw"]>[] = [
            {
                cluster: clusterName,
                type: ["raw"],
                convert: (model, msg, publish, options, meta) => {
                    if (!(msg.data instanceof Buffer)) return;
                    const parsedRawCommand = parseSWVZFRawZclCommand(msg.data);
                    if (!parsedRawCommand) return;
                    const cmdId = parsedRawCommand.commandId;
                    const payload = parsedRawCommand.payload;

                    if (endpointNames) {
                        const endpointName = utils.getKey(model.endpoint?.(meta.device) ?? {}, msg.endpoint.ID);
                        if (!endpointName || !endpointNames.includes(endpointName)) return;
                    }

                    if (cmdId === commandId.irrigationPlanSettings) {
                        if (payload.length < 1) {
                            logger.error("irrigationPlanSettingsReply invalid payload length", NS);
                            return;
                        }

                        const status = payload.readUInt8(0);
                        if (status !== 0) {
                            logger.error(`irrigationPlanSettingsReply failed, status=${status}`, NS);
                        }
                        return;
                    }

                    if (cmdId === commandId.irrigationPlanReport) {
                        if (payload.length < 28) return;
                        const property = utils.postfixWithEndpointName("irrigation_plan_report", msg, model, meta);

                        // Payload byte offset
                        let offset = 0;

                        // Plan index
                        const planIndex = payload.readUInt8(offset);
                        offset += 1;

                        // Whether schedule is enabled
                        const enableState = payload.readUInt8(offset);
                        offset += 1;

                        // Loop type
                        const loopType = payload.readUInt16BE(offset);
                        const loopTypeMode = (loopType >> 8) & 0xff; // Loop mode
                        const loopTypeValue = loopType & 0xff; // Loop configuration
                        offset += 2;

                        // Enable date(day start): device 2000-local seconds -> Unix UTC seconds
                        const enableDatetimeDevice = payload.readUInt32BE(offset);
                        const offsetSeconds = getRuntimeLocalOffsetSeconds(enableDatetimeDevice + YEAR_2000_IN_UTC);
                        const enableDatetimeUTC = deviceLocal2000ToUTCSeconds(enableDatetimeDevice, offsetSeconds);
                        offset += 4;

                        // Irrigation mode
                        const irrigationMode = payload.readUInt8(offset);
                        offset += 1;

                        // Effective start time (seconds from 00:00)
                        const startSeconds = payload.readUInt32BE(offset);
                        const enableDateISO = formatUtcSecondsToIsoWithOffset(enableDatetimeUTC, offsetSeconds);
                        const enableDate = enableDateISO.slice(0, 10);
                        const startHours = Math.floor(startSeconds / 3600);
                        const startMinutes = Math.floor((startSeconds % 3600) / 60);
                        const startTime = `${String(startHours).padStart(2, "0")}:${String(startMinutes).padStart(2, "0")}`;
                        offset += 4;

                        // Irrigation duration
                        const irrigationTotalDuration = payload.readUInt16BE(offset);
                        offset += 2;

                        const irrigationDuration = payload.readUInt16BE(offset);
                        offset += 2;

                        // Interval duration
                        const intervalDuration = payload.readUInt16BE(offset);
                        offset += 2;

                        // Irrigation amount unit
                        const irrigationAmountUnit = SWVZNEIrrigationAmountUnitFromDeviceCode(payload.readUInt8(offset), meta.device);
                        offset += 1;

                        // Irrigation amount
                        const irrigationAmount = payload.readUInt16BE(offset);
                        offset += 2;

                        // Fail-safe timeout
                        const failSafe = payload.readUInt16BE(offset);
                        offset += 2;

                        // Create datetime: Unix UTC seconds
                        const createDatetimeDevice = payload.readUInt32BE(offset);
                        const createDatetimeISO = formatUtcSecondsToIsoWithOffset(createDatetimeDevice, offsetSeconds);

                        const plan: KeyValue = {
                            plan_index: planIndex,
                            enable_state: enableState === 1,
                            loop_type_mode: loopTypeModeMapping[loopTypeMode],
                            loop_type_interval_days: loopTypeMode === loopTypeModeMappingReverse.day_interval ? loopTypeValue : 0,
                            loop_type_week_days:
                                loopTypeMode === loopTypeModeMappingReverse.weekdays
                                    ? decodeLoopTypeWeekDays(loopTypeValue)
                                    : decodeLoopTypeWeekDays(0),
                            enable_date: enableDate,
                            start_time: startTime,
                            irrigation_mode: hasFlowMeter
                                ? (irrigationModeMapping[irrigationMode] ?? "duration")
                                : irrigationModeMapping[irrigationMode] === "duration_with_interval"
                                  ? "duration_with_interval"
                                  : "duration",
                            irrigation_total_duration: irrigationTotalDuration,
                            irrigation_duration: irrigationDuration,
                            interval_duration: intervalDuration,
                            ...(hasFlowMeter
                                ? {
                                      ...(irrigationAmountUnit ? {irrigation_amount_unit: irrigationAmountUnit} : {}),
                                      irrigation_amount: irrigationAmount,
                                      fail_safe: failSafe,
                                  }
                                : {}),
                            create_datetime: createDatetimeISO,
                        };

                        const endpointName = endpointNames ? utils.getKey(model.endpoint?.(meta.device) ?? {}, msg.endpoint.ID) : undefined;
                        const storeKey = `irrigation_plan_reports_${endpointName ?? "default"}`;
                        const storeEntity = meta.device ?? msg.device ?? msg.endpoint;
                        const result: KeyValueAny = {[property]: plan};
                        const slotProperty = utils.postfixWithEndpointName(`irrigation_plan_report_${planIndex}`, msg, model, meta);
                        if (!storeEntity) {
                            result[slotProperty] = plan;
                            return result;
                        }
                        const reportsByIndex = utils.isObject(globalStore.getValue(storeEntity, storeKey, {}))
                            ? {...globalStore.getValue(storeEntity, storeKey, {})}
                            : {};
                        reportsByIndex[planIndex] = plan;
                        globalStore.putValue(storeEntity, storeKey, reportsByIndex);

                        for (const [cachedPlanIndex, cachedPlan] of Object.entries(reportsByIndex)) {
                            result[utils.postfixWithEndpointName(`irrigation_plan_report_${cachedPlanIndex}`, msg, model, meta)] = cachedPlan;
                        }
                        return result;
                    }
                },
            },
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: ["irrigation_plan_settings"],
                endpoints: endpointNames,
                convertSet: async (entity, key, value, meta) => {
                    utils.assertObject(value, key);
                    const parseIntWithDefault = (fieldName: string, defaultValue: number, min: number, max: number): number | undefined => {
                        const raw = value[fieldName];
                        const parsed = raw === undefined || raw === null ? defaultValue : Number(raw);
                        if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
                            logger.error(`irrigation_plan_settings invalid ${fieldName}, expected integer in range [${min}, ${max}].`, NS);
                            return;
                        }
                        return parsed;
                    };

                    const payloadValue: Uint8Array = new Uint8Array(28);
                    let i = 0;

                    // Plan index
                    const planIndex = parseIntWithDefault("plan_index", 0, 0, 5);
                    if (planIndex === undefined) {
                        return;
                    }
                    payloadValue[i++] = planIndex & 0xff;
                    // Whether schedule is enabled
                    payloadValue[i++] = value.enable_state ? 0x01 : 0x00;

                    // Loop type
                    const loopTypeModeKey =
                        typeof value.loop_type_mode === "string" && value.loop_type_mode in loopTypeModeMappingReverse
                            ? (value.loop_type_mode as keyof typeof loopTypeModeMappingReverse)
                            : "odd_days";
                    const loopTypeMode = loopTypeModeMappingReverse[loopTypeModeKey];
                    let loopTypeValueCode = 0;
                    if (loopTypeMode === loopTypeModeMappingReverse.day_interval) {
                        const loopTypeIntervalDays = parseIntWithDefault("loop_type_interval_days", 1, 1, 30);
                        if (loopTypeIntervalDays === undefined) {
                            return;
                        }
                        loopTypeValueCode = loopTypeIntervalDays;
                    } else if (loopTypeMode === loopTypeModeMappingReverse.weekdays) {
                        const weekDays = value.loop_type_week_days;
                        if (utils.isObject(weekDays)) {
                            for (const dayName of loopTypeWeekDayNames) {
                                if (weekDays[dayName] === true) {
                                    loopTypeValueCode |= loopTypeWeekDayBitMapping[dayName];
                                }
                            }
                        }
                    }
                    const loopTypeWord = (loopTypeMode << 8) | loopTypeValueCode;
                    payloadValue[i++] = (loopTypeWord >> 8) & 0xff;
                    payloadValue[i++] = loopTypeWord & 0xff;

                    // Enable date: start of local day -> device local-2000 seconds
                    const enableDateValue = value.enable_date;
                    if (!utils.isString(enableDateValue)) {
                        logger.error("irrigation_plan_settings invalid enable_date, expected local date in YYYY-MM-DD format.", NS);
                        return;
                    }
                    const enableDateMatch = enableDateValue.match(/^(\d{4})-(\d{2})-(\d{2})$/);
                    if (!enableDateMatch) {
                        logger.error("irrigation_plan_settings invalid enable_date, expected local date in YYYY-MM-DD format.", NS);
                        return;
                    }
                    const enableYear = Number(enableDateMatch[1]);
                    const enableMonth = Number(enableDateMatch[2]);
                    const enableDay = Number(enableDateMatch[3]);
                    const enableDateUtcMs = Date.UTC(enableYear, enableMonth - 1, enableDay, 0, 0, 0);
                    const enableDateUtc = new Date(enableDateUtcMs);
                    if (
                        enableDateUtc.getUTCFullYear() !== enableYear ||
                        enableDateUtc.getUTCMonth() !== enableMonth - 1 ||
                        enableDateUtc.getUTCDate() !== enableDay
                    ) {
                        logger.error("irrigation_plan_settings invalid enable_date, expected local date in YYYY-MM-DD format.", NS);
                        return;
                    }
                    const enableDatetime = Math.floor(enableDateUtcMs / 1000) - YEAR_2000_IN_UTC;
                    if (enableDatetime < 0 || enableDatetime > 0xffffffff) {
                        logger.error("irrigation_plan_settings invalid enable_date, converted 2000-local value out of uint32 range.", NS);
                        return;
                    }
                    payloadValue[i++] = (enableDatetime >> 24) & 0xff;
                    payloadValue[i++] = (enableDatetime >> 16) & 0xff;
                    payloadValue[i++] = (enableDatetime >> 8) & 0xff;
                    payloadValue[i++] = enableDatetime & 0xff;

                    // Irrigation mode
                    let irrigationModeCode = irrigationModeMappingReverse.duration;
                    if (hasFlowMeter) {
                        const irrigationModeKey =
                            typeof value.irrigation_mode === "string"
                                ? (value.irrigation_mode as keyof typeof irrigationModeMappingReverse)
                                : "duration";
                        irrigationModeCode = irrigationModeMappingReverse[irrigationModeKey] ?? irrigationModeMappingReverse.duration;
                    } else {
                        const irrigationModeKey = value.irrigation_mode === "duration_with_interval" ? "duration_with_interval" : "duration";
                        irrigationModeCode = irrigationModeMappingReverse[irrigationModeKey];
                    }
                    payloadValue[i++] = irrigationModeCode & 0xff;

                    // Start time offset from start of local day.
                    const startTimeValue = value.start_time;
                    if (!utils.isString(startTimeValue)) {
                        logger.error("irrigation_plan_settings invalid start_time, expected HH:mm.", NS);
                        return;
                    }
                    const startTimeMatch = startTimeValue.match(/^([01]\d|2[0-3]):([0-5]\d)$/);
                    if (!startTimeMatch) {
                        logger.error("irrigation_plan_settings invalid start_time, expected HH:mm.", NS);
                        return;
                    }
                    const startSeconds = Number(startTimeMatch[1]) * 3600 + Number(startTimeMatch[2]) * 60;
                    payloadValue[i++] = (startSeconds >> 24) & 0xff;
                    payloadValue[i++] = (startSeconds >> 16) & 0xff;
                    payloadValue[i++] = (startSeconds >> 8) & 0xff;
                    payloadValue[i++] = startSeconds & 0xff;

                    // Total irrigation duration
                    const irrigationTotalDuration = parseIntWithDefault("irrigation_total_duration", 10, 0, 719);
                    if (irrigationTotalDuration === undefined) {
                        return;
                    }
                    payloadValue[i++] = (irrigationTotalDuration >> 8) & 0xff;
                    payloadValue[i++] = irrigationTotalDuration & 0xff;

                    // Irrigation duration
                    const irrigationDuration = parseIntWithDefault("irrigation_duration", 2, 1, 60);
                    if (irrigationDuration === undefined) {
                        return;
                    }
                    payloadValue[i++] = (irrigationDuration >> 8) & 0xff;
                    payloadValue[i++] = irrigationDuration & 0xff;

                    // Interval duration
                    const intervalDuration = parseIntWithDefault("interval_duration", 3, 1, 60);
                    if (intervalDuration === undefined) {
                        return;
                    }
                    payloadValue[i++] = (intervalDuration >> 8) & 0xff;
                    payloadValue[i++] = intervalDuration & 0xff;

                    // Irrigation amount unit
                    let irrigationAmountUnit = hasFlowMeter ? value.irrigation_amount_unit : "liter";
                    if (hasFlowMeter && irrigationAmountUnit === undefined && featureGates.swvzne_supports_unified_imperial_gallon(meta.device)) {
                        irrigationAmountUnit = meta.state.water_flow_unit;
                    }
                    const irrigationAmountUnitCode = SWVZNEIrrigationAmountUnitToDeviceCode(irrigationAmountUnit ?? "liter", meta.device);
                    if (irrigationAmountUnitCode === undefined) {
                        logger.error("irrigation_plan_settings invalid irrigation_amount_unit, expected one of: us_gallon, liter.", NS);
                        return;
                    }
                    payloadValue[i++] = irrigationAmountUnitCode & 0xff;

                    // Irrigation amount
                    const irrigationAmountValue = hasFlowMeter ? parseIntWithDefault("irrigation_amount", 30, 1, 10000) : 10;
                    if (irrigationAmountValue === undefined) {
                        return;
                    }
                    const irrigationAmount = irrigationAmountValue;
                    payloadValue[i++] = (irrigationAmount >> 8) & 0xff;
                    payloadValue[i++] = irrigationAmount & 0xff;

                    // Fail-safe timeout
                    const failSafe = hasFlowMeter ? parseIntWithDefault("fail_safe", 10, 0, 719) : 10;
                    if (failSafe === undefined) {
                        return;
                    }
                    payloadValue[i++] = (failSafe >> 8) & 0xff;
                    payloadValue[i++] = failSafe & 0xff;

                    // Create datetime: Unix UTC seconds.
                    if (!utils.isString(value.create_datetime)) {
                        logger.error(
                            "irrigation_plan_settings invalid create_datetime, expected ISO 8601 datetime with timezone offset (Z or ±HH:mm).",
                            NS,
                        );
                        return;
                    }
                    const createDatetimeUTC = parseIsoWithOffsetToUtcSeconds(value.create_datetime);
                    if (createDatetimeUTC === undefined) {
                        logger.error(
                            "irrigation_plan_settings invalid create_datetime, expected ISO 8601 datetime with timezone offset (Z or ±HH:mm).",
                            NS,
                        );
                        return;
                    }
                    if (createDatetimeUTC < 0 || createDatetimeUTC > 0xffffffff) {
                        logger.error("irrigation_plan_settings invalid create_datetime, converted unix out of uint32 range.", NS);
                        return;
                    }
                    payloadValue[i++] = (createDatetimeUTC >> 24) & 0xff;
                    payloadValue[i++] = (createDatetimeUTC >> 16) & 0xff;
                    payloadValue[i++] = (createDatetimeUTC >> 8) & 0xff;
                    payloadValue[i++] = createDatetimeUTC & 0xff;

                    await utils
                        .determineEndpoint(entity, meta, clusterName)
                        .command<typeof clusterName, "irrigationPlanSettings", SonoffSwvzn>(
                            clusterName,
                            "irrigationPlanSettings",
                            {data: Array.from(payloadValue)},
                            defaultResponseOptions,
                        );

                    const state = {...value};
                    if (featureGates.swvzne_supports_unified_imperial_gallon(meta.device)) {
                        delete state.irrigation_amount_unit;
                    }
                    return {state: {[key]: state}};
                },
            },
        ];

        return {
            exposes: [expose],
            fromZigbee,
            toZigbee,
            isModernExtend: true,
        };
    },
    irrigationPlanRemove: (endpointNames?: string[]): ModernExtend => {
        const clusterName = "customClusterEwelink";

        const baseExposes = [
            e
                .composite("irrigation_plan_remove", "irrigation_plan_remove", ea.SET)
                .withDescription("Remove irrigation plan")
                .withFeature(
                    e.numeric("plan_index", ea.SET).withValueMin(0).withValueMax(5).withDescription("The index of the irrigation plan to remove"),
                ),
        ];
        const exposes = baseExposes.flatMap((expose) => exposeCompositeEndpoints(expose, endpointNames));

        const toZigbee: Tz.Converter[] = [
            {
                key: ["irrigation_plan_remove"],
                endpoints: endpointNames,
                convertSet: async (entity, key, value, meta) => {
                    utils.assertObject(value, key);
                    const planIndex = Number(value.plan_index);
                    const data = Buffer.alloc(1);
                    data.writeUInt8(planIndex & 0xff, 0);

                    await utils
                        .determineEndpoint(entity, meta, clusterName)
                        .command<"customClusterEwelink", "irrigationPlanRemove", SonoffSwvzn>(
                            clusterName,
                            "irrigationPlanRemove",
                            {data: Array.from(data)},
                            {disableDefaultResponse: true},
                        );

                    const settingsProperty = meta.endpoint_name
                        ? `irrigation_plan_settings_${planIndex}_${meta.endpoint_name}`
                        : `irrigation_plan_settings_${planIndex}`;

                    return {
                        state: {
                            [key]: {plan_index: planIndex},
                            [settingsProperty]: null,
                        },
                    };
                },
            },
        ];

        return {
            exposes,
            fromZigbee: [],
            toZigbee,
            isModernExtend: true,
        };
    },
    irrigationPlanRemovedReport: (endpointNames?: string[]): ModernExtend => {
        const clusterName = "customClusterEwelink";
        const commandId = {
            irrigationPlanRemovedReport: 0x0a,
        };

        const exposes = utils.exposeEndpoints(
            e
                .numeric("irrigation_plan_removed_report", ea.STATE)
                .withDescription("Local irrigation plan removed report")
                .withValueMin(0)
                .withValueMax(5),
            endpointNames,
        );

        const fromZigbee: Fz.Converter<"customClusterEwelink", SonoffSwvzn, ["raw"]>[] = [
            {
                cluster: clusterName,
                type: ["raw"],
                convert: (model, msg, publish, options, meta) => {
                    if (!(msg.data instanceof Buffer)) return;
                    const parsedRawCommand = parseSWVZFRawZclCommand(msg.data);
                    if (!parsedRawCommand) return;
                    if (parsedRawCommand.commandId !== commandId.irrigationPlanRemovedReport) return;

                    if (endpointNames) {
                        const endpointName = utils.getKey(model.endpoint?.(meta.device) ?? {}, msg.endpoint.ID);
                        if (!endpointName || !endpointNames.includes(endpointName)) return;
                    }

                    const payload = parsedRawCommand.payload;
                    if (payload.length < 1) {
                        logger.error("irrigationPlanRemovedReport invalid payload length", NS);
                        return;
                    }

                    const planIndex = payload.readUInt8(0);
                    const reportProperty = utils.postfixWithEndpointName("irrigation_plan_removed_report", msg, model, meta);
                    const settingsProperty = utils.postfixWithEndpointName(`irrigation_plan_settings_${planIndex}`, msg, model, meta);

                    return {
                        [reportProperty]: planIndex,
                        [settingsProperty]: null,
                    };
                },
            },
        ];

        return {
            exposes,
            fromZigbee,
            toZigbee: [],
            isModernExtend: true,
        };
    },
    rainDelay: (): ModernExtend => {
        const clusterName = "customClusterEwelink";

        const exposes = [
            e
                .text("rain_delay", ea.SET)
                .withDescription('Schedule delay end time in ISO format with timezone (e.g. YYYY-MM-DDTHH:mm:ss+08:00), or "0" to disable'),
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: ["rain_delay"],
                convertSet: async (entity, key, value, meta) => {
                    if (!utils.isString(value)) {
                        logger.error("Invalid rain_delay, expected ISO 8601 datetime with timezone offset (Z or ±HH:mm).", NS);
                        return;
                    }

                    let delayEndTimeDevice: number;
                    let delayEndTimeUTC: number | undefined;
                    let stateValue = value;
                    if (value === "0") {
                        delayEndTimeDevice = 0;
                    } else {
                        delayEndTimeUTC = parseIsoWithOffsetToUtcSeconds(value);
                        if (delayEndTimeUTC === undefined) {
                            logger.error("Invalid rain_delay, expected ISO 8601 datetime with timezone offset (Z or ±HH:mm).", NS);
                            return;
                        }

                        const offsetSeconds = getRuntimeLocalOffsetSeconds(Math.floor(Date.now() / 1000));
                        delayEndTimeDevice = utcToDeviceLocal2000Seconds(delayEndTimeUTC, offsetSeconds);
                        stateValue = formatUtcSecondsToIsoWithOffset(delayEndTimeUTC, offsetSeconds);
                    }
                    if (delayEndTimeDevice < 0 || delayEndTimeDevice > 0xffffffff) {
                        logger.error("Invalid rain_delay, converted device 2000-local value out of uint32 range.", NS);
                        return;
                    }
                    const data = [
                        (delayEndTimeDevice >>> 24) & 0xff,
                        (delayEndTimeDevice >>> 16) & 0xff,
                        (delayEndTimeDevice >>> 8) & 0xff,
                        delayEndTimeDevice & 0xff,
                    ];
                    await entity.command<"customClusterEwelink", "rainDelay", SonoffSwvzn>(
                        clusterName,
                        "rainDelay",
                        {data},
                        {disableDefaultResponse: true},
                    );

                    return {state: {[key]: stateValue}};
                },
            },
        ];

        return {
            exposes,
            fromZigbee: [],
            toZigbee,
            isModernExtend: true,
        };
    },
    clearConsumptionHistory: (): ModernExtend => {
        const clusterName = "customClusterEwelink";
        const commandName = "clearHistory";
        const clearPayload = {deviceType: 0x02, deviceLength: 0x01, eventType: 0x00} as const;
        const toZigbee: Tz.Converter[] = [
            {
                key: ["clear_history"],
                convertSet: async (entity, key, value, meta) => {
                    utils.assertString(value, key);
                    const normalizedValue = value.toLowerCase();
                    if (normalizedValue !== "clear") {
                        throw new Error(`Unsupported ${key} value: '${value}', expected 'clear'`);
                    }

                    // Most Sonoff private-cluster commands on this device work without a manufacturer-specific frame header.
                    await entity.command<typeof clusterName, typeof commandName, SonoffBasicZB1GSP>(clusterName, commandName, clearPayload, {
                        disableDefaultResponse: false,
                    });

                    // Clear local cache fields to avoid stale UI data after a successful clear command.
                    return {state: {clear_history: normalizedValue, consumption_records: null, consumption_records_dst: null}};
                },
            },
        ];

        return {
            exposes: [e.enum("clear_history", ea.SET, ["clear"]).withDescription("Clear historical electricity data.")],
            toZigbee,
            isModernExtend: true,
        };
    },
    readConsumptionRecord(clusterName: "customClusterEwelink", commandName: "readRecord"): ModernExtend {
        const expose: DefinitionExposesFunction = (device) => [
            e.text("consumption_records", ea.STATE),
            e.text("consumption_records_dst", ea.STATE),
            e
                .composite("read_consumption_records", "read_consumption_records", ea.SET)
                .withDescription("Read power-consumption history records (24h / monthly days / halfyear months).")
                .withFeature(
                    e
                        .enum("type", ea.SET, ["get24Hours", "get30Days", "get180Days"])
                        .withDescription("Record type: get24Hours, get30Days or get180Days."),
                )
                .withFeature(
                    e
                        .numeric("index", ea.SET)
                        .withValueMin(0)
                        .withValueMax(240)
                        .withValueStep(1)
                        .withDescription("Block index: 24h => 0/1/240(DST), 30d => 0/1, 180d => 0. For 24h/30d, index=0 auto-fetches block 0+1."),
                )
                .withFeature(
                    e
                        .numeric("offset", ea.SET)
                        .withValueMin(0)
                        .withValueMax(6)
                        .withDescription("Offset: 24h => 0..6(days), 30d => 0..5(months), 180d => 0."),
                ),
        ];

        const fromZigbee: Fz.Converter<"customClusterEwelink", SonoffEwelink, ["raw"]>[] = [
            {
                cluster: "customClusterEwelink",
                type: ["raw"],
                convert: (model, msg, publish, options, meta) => {
                    if (!(msg.data instanceof Buffer)) {
                        return;
                    }

                    const parsedRawCommand = parseSWVZFRawZclCommand(msg.data);
                    if (parsedRawCommand?.commandId !== 0x02) {
                        return;
                    }

                    const body = parsedRawCommand.payload;
                    if (body.length < 4) {
                        return;
                    }

                    const status = body[0];
                    const subCmd = body[1];
                    const offset = body[2];
                    const recordIndex = body[3];
                    const recordData = Array.from(body.subarray(4));

                    if (![0, 1, 2].includes(subCmd)) {
                        return;
                    }

                    if (status !== 0x00) {
                        logger.warning(
                            `readConsumptionRecord failed with status=${status}, subCmd=${subCmd}, offset=${offset}, recordIndex=${recordIndex}`,
                            NS,
                        );
                        return;
                    }

                    if (subCmd === 0 && recordIndex === 240) {
                        const count = recordData[0] ?? 0;
                        // biome-ignore lint/style/useNamingConvention: JSON payload key follows existing external format
                        const records: Array<{day_offset: number; hour: number; usage: number}> = [];

                        for (let i = 1; i + 5 < recordData.length; i += 6) {
                            const dayOffset = recordData[i];
                            const hour = recordData[i + 1];
                            const usage =
                                (recordData[i + 2] | (recordData[i + 3] << 8) | (recordData[i + 4] << 16) | (recordData[i + 5] << 24)) >>> 0;
                            if (usage !== 0xffffffff) {
                                records.push({day_offset: dayOffset, hour, usage});
                            }
                        }

                        return {consumption_records_dst: JSON.stringify({type: "dst_repeat", offset, count, records})};
                    }

                    let value: {
                        type: string;
                        offset?: number;
                        index?: number;
                        records?: Array<{usage: number | null; start: string; end: string}>;
                    };
                    if (subCmd === 0) {
                        if (![0, 1].includes(recordIndex)) {
                            logger.warning(`readConsumptionRecord invalid 24h recordIndex=${recordIndex}`, NS);
                            return;
                        }

                        const records: Array<{usage: number; start: string; end: string}> = [];
                        const start = new Date();
                        start.setHours(0, 0, 0, 0);
                        start.setDate(start.getDate() - offset);
                        if (recordIndex === 1) {
                            start.setHours(start.getHours() + 18);
                        }

                        for (let i = 0; i + 3 < recordData.length; i += 4) {
                            const usage = (recordData[i] | (recordData[i + 1] << 8) | (recordData[i + 2] << 16) | (recordData[i + 3] << 24)) >>> 0;
                            const end = new Date(start.getTime() + 3600 * 1000);
                            if (usage !== 0xffffffff) {
                                records.push({usage, start: start.toISOString(), end: end.toISOString()});
                            }
                            start.setTime(end.getTime());
                        }

                        value = {type: "day_of_hour", offset, index: recordIndex, records};
                    } else if (subCmd === 1) {
                        if (![0, 1].includes(recordIndex)) {
                            logger.warning(`readConsumptionRecord invalid 30d recordIndex=${recordIndex}`, NS);
                            return;
                        }

                        const records: Array<{usage: number; start: string; end: string}> = [];
                        const start = new Date();
                        start.setDate(1);
                        start.setHours(0, 0, 0, 0);
                        start.setMonth(start.getMonth() - offset);
                        if (recordIndex === 1) {
                            start.setDate(start.getDate() + 18);
                        }

                        for (let i = 0; i + 3 < recordData.length; i += 4) {
                            const usage = (recordData[i] | (recordData[i + 1] << 8) | (recordData[i + 2] << 16) | (recordData[i + 3] << 24)) >>> 0;
                            const end = new Date(start.getTime());
                            end.setDate(end.getDate() + 1);
                            if (usage !== 0xffffffff) {
                                records.push({usage, start: start.toISOString(), end: end.toISOString()});
                            }
                            start.setTime(end.getTime());
                        }

                        value = {type: "day_of_month", offset, index: recordIndex, records};
                    } else {
                        if (recordIndex !== 0) {
                            logger.warning(`readConsumptionRecord invalid 180d recordIndex=${recordIndex}`, NS);
                            return;
                        }

                        const records: Array<{usage: number | null; start: string; end: string}> = [];
                        const total = Math.floor(recordData.length / 4);

                        for (let i = 0; i < total; i++) {
                            const dataIndex = i * 4;
                            const usageRaw =
                                (recordData[dataIndex] |
                                    (recordData[dataIndex + 1] << 8) |
                                    (recordData[dataIndex + 2] << 16) |
                                    (recordData[dataIndex + 3] << 24)) >>>
                                0;
                            const usage = usageRaw === 0xffffffff ? null : usageRaw;

                            const monthsBack = total - 1 - i;
                            const start = new Date();
                            start.setDate(1);
                            start.setHours(0, 0, 0, 0);
                            start.setMonth(start.getMonth() - monthsBack);

                            const end = new Date(start.getTime());
                            end.setMonth(end.getMonth() + 1);
                            records.push({usage, start: start.toISOString(), end: end.toISOString()});
                        }

                        value = {type: "month_of_halfyear", records};
                    }

                    if ((value.type === "day_of_hour" || value.type === "day_of_month") && typeof meta.state?.consumption_records === "string") {
                        try {
                            const existing = JSON.parse(meta.state.consumption_records) as typeof value;
                            if (existing.type === value.type && existing.offset === value.offset && Array.isArray(existing.records)) {
                                const mergedByRange = new Map<string, NonNullable<typeof value.records>[number]>();
                                for (const record of existing.records) {
                                    mergedByRange.set(`${record.start}|${record.end}`, record);
                                }
                                for (const record of value.records ?? []) {
                                    mergedByRange.set(`${record.start}|${record.end}`, record);
                                }

                                value.records = Array.from(mergedByRange.values()).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
                            }
                        } catch {
                            // Ignore invalid stored state and publish the current frame.
                        }
                    }

                    return {consumption_records: JSON.stringify(value)};
                },
            },
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: ["read_consumption_records"],
                convertSet: async (entity, key, value, meta) => {
                    utils.assertObject(value, key);
                    const payload = value as KeyValueAny;
                    const type = String(payload.type);
                    const indexInput = Array.isArray(payload.index) ? payload.index[0] : payload.index;
                    const index = Math.trunc(Number(indexInput ?? 0));
                    const offset = Math.trunc(Number(payload.offset ?? 0));

                    if (Number.isNaN(index) || Number.isNaN(offset)) {
                        throw new Error(`read_consumption_records invalid params: ${JSON.stringify(value)}`);
                    }
                    if (!["get24Hours", "get30Days", "get180Days"].includes(type)) {
                        throw new Error(`read_consumption_records unsupported type: ${type}`);
                    }

                    let subCmd = 0x00;
                    if (type === "get24Hours") {
                        subCmd = 0x00;
                        if (offset < 0 || offset > 6) {
                            throw new Error(`read_consumption_records offset out of range for get24Hours: ${offset} (expected 0..6)`);
                        }
                        if (![0, 1, 240].includes(index)) {
                            throw new Error(`read_consumption_records index out of range for get24Hours: ${index} (expected 0, 1, 240)`);
                        }
                    } else if (type === "get30Days") {
                        subCmd = 0x01;
                        if (offset < 0 || offset > 5) {
                            throw new Error(`read_consumption_records offset out of range for get30Days: ${offset} (expected 0..5)`);
                        }
                        if (![0, 1].includes(index)) {
                            throw new Error(`read_consumption_records index out of range for get30Days: ${index} (expected 0, 1)`);
                        }
                    } else {
                        subCmd = 0x02;
                        if (offset !== 0) {
                            throw new Error(`read_consumption_records offset for get180Days must be 0, got ${offset}`);
                        }
                        if (index !== 0) {
                            throw new Error(`read_consumption_records index for get180Days must be 0, got ${index}`);
                        }
                    }

                    let localTimestamp = Math.floor(Date.now() / 1000) + -new Date().getTimezoneOffset() * 60;
                    const metaOptions = meta.options as KeyValueAny | undefined;
                    if (typeof metaOptions?.getLocalTime === "function") {
                        const localTime = metaOptions.getLocalTime() as KeyValueAny;
                        if (typeof localTime?.timeStamp === "number" && typeof localTime?.offset === "number") {
                            localTimestamp = Math.round(localTime.timeStamp / 1000) + localTime.offset * 60;
                        }
                    }

                    const payloadValue: number[] = [subCmd, offset & 0xff, index & 0xff, 0x00, 0x00, 0x00, 0x00];
                    const normalizedLocalTimestamp = Math.max(0, Math.floor(localTimestamp)) >>> 0;
                    payloadValue[3] = normalizedLocalTimestamp & 0xff;
                    payloadValue[4] = (normalizedLocalTimestamp >> 8) & 0xff;
                    payloadValue[5] = (normalizedLocalTimestamp >> 16) & 0xff;
                    payloadValue[6] = (normalizedLocalTimestamp >> 24) & 0xff;

                    const sendReadRecord = async (recordIndex: number) => {
                        payloadValue[2] = recordIndex & 0xff;
                        await entity.command<typeof clusterName, typeof commandName, SonoffBasicZB1GSP>(
                            clusterName,
                            commandName,
                            {data: payloadValue},
                            {disableDefaultResponse: true},
                        );
                    };

                    if (type === "get24Hours" && index === 0) {
                        await sendReadRecord(0);
                        await sendReadRecord(1);
                        return {state: {[key]: {type, index: 0, offset, local_time: localTimestamp}}};
                    }

                    if (type === "get30Days" && index === 0) {
                        await sendReadRecord(0);
                        await sendReadRecord(1);
                        return {state: {[key]: {type, index: 0, offset, local_time: localTimestamp}}};
                    }

                    await sendReadRecord(index);
                    return {state: {[key]: {type, index, offset, local_time: localTimestamp}}};
                },
            },
        ];

        return {
            exposes: [expose],
            fromZigbee,
            toZigbee,
            isModernExtend: true,
        };
    },
    faultCodeMiniZb1gsp: (args: {hasSwitch: boolean}): ModernExtend => {
        const clusterName = "customClusterEwelink" as const;
        const attributeName = "faultCode" as const;

        const faultStates = [
            {name: "device_overheated", bit: 0b001},
            {name: "metering_communication_error", bit: 0b010},
            {name: "overload_protection", bit: 0b100},
        ].filter((fault) => args.hasSwitch || fault.name !== "device_overheated");

        const exposes = faultStates.map((fault) => {
            const expose = e.binary(fault.name, ea.STATE_GET, "Alarm Active", "Normal").withCategory("diagnostic");
            return fault.name === "overload_protection" ? expose.withLabel("Electrical Status") : expose;
        });

        const fromZigbee: Fz.Converter<typeof clusterName, SonoffEwelink, ["attributeReport", "readResponse"]>[] = [
            {
                cluster: clusterName,
                type: ["attributeReport", "readResponse"],
                convert: (model, msg) => {
                    if (msg.data.faultCode === undefined) return;

                    const value = msg.data.faultCode;
                    utils.assertNumber(value);

                    const tlv = value >>> 0;
                    const type = (tlv >>> 24) & 0xff;
                    const length = (tlv >>> 16) & 0xff;
                    if (type !== 0x07 || length !== 0x02) return;

                    const faultValue = tlv & 0xffff;
                    const result: KeyValue = {};
                    for (const fault of faultStates) {
                        result[fault.name] = (faultValue & fault.bit) !== 0 ? "Alarm Active" : "Normal";
                    }
                    return result;
                },
            },
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: faultStates.map((fault) => fault.name),
                convertGet: async (entity) => {
                    await entity.read<typeof clusterName, SonoffEwelink>(clusterName, [attributeName], defaultResponseOptions);
                },
            },
        ];

        return {
            exposes,
            fromZigbee,
            toZigbee,
            isModernExtend: true,
        };
    },
    detachRelayActionEvent: (): ModernExtend => {
        const clusterName = "customClusterEwelink" as const;
        const actionLookup: {[key: number]: string} = {
            1: "single_click",
            2: "double_click",
            3: "long_press",
            4: "switch_on",
            5: "switch_off",
        };

        const fromZigbee: Fz.Converter<typeof clusterName, SonoffEwelink, ["attributeReport"]>[] = [
            {
                cluster: clusterName,
                type: ["attributeReport"],
                convert: (model, msg) => {
                    if (msg.data.detachRelayActionEvent === undefined) return;

                    const action = actionLookup[msg.data.detachRelayActionEvent];
                    if (action === undefined) return;

                    return {action};
                },
            },
        ];

        return {
            exposes: [e.action(Object.values(actionLookup))],
            fromZigbee,
            toZigbee: [],
            isModernExtend: true,
        };
    },
    localFastSceneConfiguration: (args: {hasSwitch?: boolean} = {}): ModernExtend => {
        const clusterName = "customClusterEwelink" as const;
        const attributeName = "localFastSceneConfiguration" as const;
        const sceneProperty = "power_protector" as const;
        const powerProtectorType = 0x02;
        const hasSwitch = args.hasSwitch;
        const ranges = {
            maxCurrentProtect: {min: 0.1, max: 16},
            maxPowerProtect: {min: 2, max: 3840},
            voltageProtect: {min: 85, max: 277},
        };

        const powerProtectorExpose = e.composite(sceneProperty, sceneProperty, ea.STATE_SET);

        if (hasSwitch) {
            powerProtectorExpose
                .withFeature(
                    e
                        .numeric("max_current_protect", ea.STATE_SET)
                        .withUnit("A")
                        .withValueMin(ranges.maxCurrentProtect.min)
                        .withValueMax(ranges.maxCurrentProtect.max),
                )
                .withFeature(
                    e
                        .numeric("max_power_protect", ea.STATE_SET)
                        .withUnit("W")
                        .withValueMin(ranges.maxPowerProtect.min)
                        .withValueMax(ranges.maxPowerProtect.max),
                )
                .withFeature(e.binary("max_voltage_protect_enabled", ea.STATE_SET, true, false))
                .withFeature(
                    e
                        .numeric("max_voltage_protect", ea.STATE_SET)
                        .withUnit("V")
                        .withValueMin(ranges.voltageProtect.min)
                        .withValueMax(ranges.voltageProtect.max),
                )
                .withFeature(e.binary("min_voltage_protect_enabled", ea.STATE_SET, true, false))
                .withFeature(
                    e
                        .numeric("min_voltage_protect", ea.STATE_SET)
                        .withUnit("V")
                        .withValueMin(ranges.voltageProtect.min)
                        .withValueMax(ranges.voltageProtect.max),
                )
                .withFeature(e.binary("external_switch_only_recovery", ea.STATE_SET, true, false))
                .withFeature(e.binary("auto_recovery", ea.STATE_SET, true, false));
        } else {
            powerProtectorExpose
                .withLabel("Electrical Monitoring")
                .withFeature(
                    e
                        .numeric("max_current_protect", ea.STATE_SET)
                        .withUnit("A")
                        .withValueMin(ranges.maxCurrentProtect.min)
                        .withValueMax(ranges.maxCurrentProtect.max)
                        .withLabel("Overcurrent Monitoring"),
                )
                .withFeature(
                    e
                        .numeric("max_power_protect", ea.STATE_SET)
                        .withUnit("W")
                        .withValueMin(ranges.maxPowerProtect.min)
                        .withValueMax(ranges.maxPowerProtect.max)
                        .withLabel("Overpower Monitoring"),
                )
                .withFeature(e.binary("max_voltage_protect_enabled", ea.STATE_SET, true, false).withLabel("Overvoltage Monitoring"))
                .withFeature(
                    e
                        .numeric("max_voltage_protect", ea.STATE_SET)
                        .withUnit("V")
                        .withValueMin(ranges.voltageProtect.min)
                        .withValueMax(ranges.voltageProtect.max)
                        .withLabel("Overvoltage Monitoring"),
                )
                .withFeature(e.binary("min_voltage_protect_enabled", ea.STATE_SET, true, false).withLabel("Undervoltage Monitoring"))
                .withFeature(
                    e
                        .numeric("min_voltage_protect", ea.STATE_SET)
                        .withUnit("V")
                        .withValueMin(ranges.voltageProtect.min)
                        .withValueMax(ranges.voltageProtect.max)
                        .withLabel("Undervoltage Monitoring"),
                );
        }

        const exposes = [powerProtectorExpose];

        const fromZigbee: Fz.Converter<typeof clusterName, SonoffEwelink, ["attributeReport", "readResponse"]>[] = [
            {
                cluster: clusterName,
                type: ["attributeReport", "readResponse"],
                convert: (model, msg) => {
                    if (!(attributeName in msg.data)) return;
                    const bytes = zclArrayValueToBytes(msg.data.localFastSceneConfiguration);
                    if (bytes === undefined) return;
                    if (bytes.length < 3) return;

                    const result: KeyValueAny = {};
                    let index = 3;
                    while (index + 1 < bytes.length) {
                        const reportedSceneType = bytes[index];
                        const length = bytes[index + 1];
                        index += 2;
                        const value = bytes.slice(index, index + length);
                        index += length;

                        if (reportedSceneType !== powerProtectorType) continue;

                        if (value[0] !== 1) {
                            logger.error(
                                `Local fast scene ${sceneProperty} is reported as disabled. Ignoring disabled state and reporting scene data.`,
                                NS,
                            );
                        }

                        const maxVoltageProtect = readUInt32LE(value, 10);
                        const minVoltageProtect = readUInt32LE(value, 14);
                        const scene: KeyValueAny = {
                            max_current_protect: readUInt32LE(value, 1) / 1000,
                            max_power_protect: readUInt32LE(value, 5) / 1000,
                            max_voltage_protect_enabled: !!(maxVoltageProtect & 0x80000000),
                            max_voltage_protect: (maxVoltageProtect & 0x7fffffff) / 1000,
                            min_voltage_protect_enabled: !!(minVoltageProtect & 0x80000000),
                            min_voltage_protect: (minVoltageProtect & 0x7fffffff) / 1000,
                        };

                        if (hasSwitch) {
                            scene.external_switch_only_recovery = value[9] === 1;
                            scene.auto_recovery = value[18] === 1;
                        }

                        result[sceneProperty] = scene;
                    }

                    return result;
                },
            },
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: [sceneProperty],
                convertSet: async (entity, key, value, meta) => {
                    utils.assertObject(value, key);
                    if (key !== sceneProperty) {
                        throw new Error(`Unsupported local fast scene: ${key}`);
                    }

                    const scene = value as KeyValueAny;
                    const getBoolean = (property: string): boolean => {
                        const field = scene[property];
                        if (!utils.isBoolean(field)) {
                            throw new Error(`Invalid ${key}.${property}, expected boolean`);
                        }
                        return field;
                    };
                    const getCachedBoolean = (property: string): boolean => {
                        const cachedScene = meta.state?.[sceneProperty] as KeyValueAny | undefined;
                        const cachedField = cachedScene?.[property];

                        return utils.isBoolean(cachedField) ? cachedField : false;
                    };
                    const getConfiguredBoolean = (property: string, supported: boolean): boolean =>
                        supported ? getBoolean(property) : getCachedBoolean(property);
                    const getNumber = (property: string): number => {
                        const field = scene[property];
                        if (!utils.isNumber(field) || !Number.isFinite(field)) {
                            throw new Error(`Invalid ${key}.${property}, expected number`);
                        }
                        return field;
                    };
                    const assertRange = (property: string, value: number, min: number, max: number): void => {
                        if (value < min || value > max) {
                            throw new Error(`Invalid ${key}.${property}, expected value between ${min} and ${max}`);
                        }
                    };

                    const sceneValue = [1];
                    const maxCurrentProtect = getNumber("max_current_protect");
                    const maxPowerProtect = getNumber("max_power_protect");
                    const maxVoltageProtect = getNumber("max_voltage_protect");
                    const minVoltageProtect = getNumber("min_voltage_protect");
                    assertRange("max_current_protect", maxCurrentProtect, ranges.maxCurrentProtect.min, ranges.maxCurrentProtect.max);
                    assertRange("max_power_protect", maxPowerProtect, ranges.maxPowerProtect.min, ranges.maxPowerProtect.max);
                    assertRange("max_voltage_protect", maxVoltageProtect, ranges.voltageProtect.min, ranges.voltageProtect.max);
                    assertRange("min_voltage_protect", minVoltageProtect, ranges.voltageProtect.min, ranges.voltageProtect.max);

                    sceneValue.push(...toUInt32LEBytes(Math.round(maxCurrentProtect * 1000)));
                    sceneValue.push(...toUInt32LEBytes(Math.round(maxPowerProtect * 1000)));
                    sceneValue.push(getConfiguredBoolean("external_switch_only_recovery", hasSwitch) ? 1 : 0);

                    const maxVoltage = Math.round(maxVoltageProtect * 1000) & 0x7fffffff;
                    const minVoltage = Math.round(minVoltageProtect * 1000) & 0x7fffffff;
                    sceneValue.push(...toUInt32LEBytes((getBoolean("max_voltage_protect_enabled") ? 0x80000000 : 0) | maxVoltage));
                    sceneValue.push(...toUInt32LEBytes((getBoolean("min_voltage_protect_enabled") ? 0x80000000 : 0) | minVoltage));
                    sceneValue.push(getConfiguredBoolean("auto_recovery", hasSwitch) ? 1 : 0, 1);

                    const bytes = [0x00, 0x01, 0x01, powerProtectorType, sceneValue.length & 0xff, ...sceneValue];

                    await entity.write(
                        clusterName,
                        {
                            [0x7016]: {
                                value: {elementType: Zcl.DataType.UINT8, elements: bytes},
                                type: Zcl.DataType.ARRAY,
                            },
                        },
                        utils.getOptions(meta.mapped, entity),
                    );

                    const state = {...scene};
                    delete state.enabled;
                    return {state: {[key]: state}};
                },
                convertGet: async (entity) => {
                    await entity.read<typeof clusterName, SonoffEwelink>(clusterName, [attributeName], defaultResponseOptions);
                },
            },
        ];

        return {
            exposes,
            fromZigbee,
            toZigbee,
            isModernExtend: true,
        };
    },
    faultCodeMiniZb1gs: (): ModernExtend => {
        const clusterName = "customClusterEwelink" as const;
        const attributeName = "faultCode" as const;

        // 1GS only provides overheat detection.
        const faultStates = [{name: "device_overheated", bit: 0b001}];

        const exposes = faultStates.map((fault) => {
            return e.binary(fault.name, ea.STATE_GET, "Alarm Active", "Normal").withCategory("diagnostic");
        });

        const fromZigbee: Fz.Converter<typeof clusterName, SonoffEwelink, ["attributeReport", "readResponse"]>[] = [
            {
                cluster: clusterName,
                type: ["attributeReport", "readResponse"],
                convert: (model, msg) => {
                    if (msg.data.faultCode === undefined) return;

                    const value = msg.data.faultCode;
                    utils.assertNumber(value);

                    const tlv = value >>> 0;
                    const type = (tlv >>> 24) & 0xff;
                    const length = (tlv >>> 16) & 0xff;
                    if (type !== 0x07 || length !== 0x02) return;

                    const faultValue = tlv & 0xffff;
                    const result: KeyValue = {};
                    for (const fault of faultStates) {
                        result[fault.name] = (faultValue & fault.bit) !== 0 ? "Alarm Active" : "Normal";
                    }
                    return result;
                },
            },
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: faultStates.map((fault) => fault.name),
                convertGet: async (entity) => {
                    await entity.read<typeof clusterName, SonoffEwelink>(clusterName, [attributeName], defaultResponseOptions);
                },
            },
        ];

        return {
            exposes,
            fromZigbee,
            toZigbee,
            isModernExtend: true,
        };
    },

    temperatureHumidityCalculatedValues(): ModernExtend {
        const calculate = (temperature: number, humidity: number): KeyValue => {
            const saturatedVaporPressure = 0.61078 * Math.exp((17.27 * temperature) / (temperature + 237.3));
            const actualVaporPressure = (humidity / 100) * saturatedVaporPressure;
            const vpd = utils.precisionRound(saturatedVaporPressure - actualVaporPressure, 2);

            if (humidity <= 0) {
                return {vpd};
            }

            const alpha = (17.27 * temperature) / (temperature + 237.7) + Math.log(humidity / 100);
            const dewPoint = utils.precisionRound((237.7 * alpha) / (17.27 - alpha), 1);
            return {dew_point: dewPoint, vpd};
        };
        const exposes: Expose[] = [
            e
                .numeric("dew_point", ea.STATE)
                .withUnit("°C")
                .withDescription("Calculated dew point temperature")
                .withHomeAssistant({name: "Dew point"}),
            e.numeric("vpd", ea.STATE).withUnit("kPa").withDescription("Calculated vapor pressure deficit"),
        ];
        const fromZigbee: Fz.Converter<"msTemperatureMeasurement" | "msRelativeHumidity", undefined, ["attributeReport", "readResponse"]>[] = [
            {
                cluster: "msTemperatureMeasurement",
                type: ["attributeReport", "readResponse"],
                convert: (model, msg, publish, options, meta) => {
                    if (msg.data.measuredValue === undefined || !utils.isNumber(meta.state.humidity)) return;
                    return calculate(msg.data.measuredValue / 100, meta.state.humidity);
                },
            },
            {
                cluster: "msRelativeHumidity",
                type: ["attributeReport", "readResponse"],
                convert: (model, msg, publish, options, meta) => {
                    if (msg.data.measuredValue === undefined || !utils.isNumber(meta.state.temperature)) return;
                    return calculate(meta.state.temperature, msg.data.measuredValue / 100);
                },
            },
        ];

        return {
            exposes,
            fromZigbee,
            isModernExtend: true,
        };
    },
    // Clear the stale battery state when the device reports that it is using external power.
    powerSupplyModeWithChangeBatteryState: (): ModernExtend => {
        const lookup = {battery: 0x00, external: 0x01};

        return m.enumLookup<"customClusterEwelink", SonoffSnzb09p>({
            name: "power_supply_mode",
            lookup,
            cluster: "customClusterEwelink",
            attribute: "powerSupplyMode",
            access: "STATE_GET",
            entityCategory: "diagnostic",
            description: "Current power source of the device.",
            fzConvert: (_model, msg, _publish, _options, meta) => {
                if (msg.data.powerSupplyMode === undefined) return;

                const powerSupplyMode = utils.getFromLookupByValue(msg.data.powerSupplyMode, lookup);
                if (powerSupplyMode === "external") {
                    void msg.endpoint.read("genPowerCfg", ["batteryPercentageRemaining"]);
                }
                return {
                    power_supply_mode: powerSupplyMode,
                    ...(powerSupplyMode === "external" && meta.state.battery !== 100 ? {battery: null} : {}),
                };
            },
        });
    },
    // extend the original ability of battery
    batteryWithPowerSupplyMode: (): ModernExtend => {
        const batteryExtend = m.battery();

        return {
            ...batteryExtend,
            fromZigbee: [fzLocal.snzb_09p_battery],
        };
    },
    readRecordWithMultiConsumption: (args: {withCost: boolean; model?: string; target?: string}): ModernExtend => {
        const clusterName = "customClusterEwelink" as const;
        const commandName = "readElectricityRecords" as const;
        const recordTypes = {
            hour: 0x00,
            day: 0x01,
            month: 0x02,
            year: 0x03,
        } as const;
        const recordTypeBySubCommand: {[key: number]: keyof typeof recordTypes} = {
            0: "hour",
            1: "day",
            2: "month",
            3: "year",
        };

        const electricityRecordSubCommands = [0, 1, 2, 3];
        const energyRecord24hSubCommand = 0x04;
        const readRecordTimeout = 10 * 1000;
        const readAllRecordTime = 0xffffffff;

        type RecordType = keyof typeof recordTypes;

        // Collect multi-packet responses before publishing the complete result.
        type ReadRecordCache = {
            type: RecordType;
            subCommand: number;
            recordsByPacket: Map<number, KeyValueAny[]>;
            electricalFlag?: number;
            startTime?: number;
            endTime?: number;
            totalPacket?: number;
            requestedPacket?: number;
            offsetSeconds: number;
            isPagedAllRecordRead?: boolean;
            isPagedRecordRead?: boolean;
            timeout?: ReturnType<typeof setTimeout>;
        };

        const readRecordCaches = new Map<string, ReadRecordCache>();

        // Isolate concurrent reads by endpoint and record type.
        const getReadRecordCacheKey = (endpoint: Zh.Endpoint, subCommand: number): string => {
            return `${endpoint.deviceIeeeAddress}_${endpoint.ID}_${subCommand}`;
        };

        const clearReadRecordCacheTimeout = (cache: ReadRecordCache): void => {
            if (cache.timeout !== undefined) {
                clearTimeout(cache.timeout);
                delete cache.timeout;
            }
        };

        const clearReadRecordCache = (cacheKey: string): void => {
            const cache = readRecordCaches.get(cacheKey);
            if (cache !== undefined) {
                clearReadRecordCacheTimeout(cache);
            }
            readRecordCaches.delete(cacheKey);
        };

        const getReadRecordRecords = (cache: ReadRecordCache): KeyValueAny[] => {
            return Array.from(cache.recordsByPacket.keys())
                .sort((a, b) => a - b)
                .flatMap((packetIndex) => cache.recordsByPacket.get(packetIndex) ?? []);
        };

        const getMonthStartUtcSeconds = (utcSeconds: number, monthOffset: number, offsetSeconds: number): number => {
            const localDate = new Date((utcSeconds + offsetSeconds) * 1000);
            const monthStartLocalMs = Date.UTC(localDate.getUTCFullYear(), localDate.getUTCMonth() + monthOffset, 1);
            return Math.floor(monthStartLocalMs / 1000) - offsetSeconds;
        };

        const getRecordsTimeRangeLog = (records: KeyValueAny[]): string => {
            const recordsWithTime = records.filter((record) => utils.isString(record.start) && utils.isString(record.end));
            if (recordsWithTime.length === 0) {
                return "";
            }

            const firstRecord = recordsWithTime[0];
            const lastRecord = recordsWithTime[recordsWithTime.length - 1];
            return `, time range ${firstRecord.start} - ${lastRecord.end}`;
        };

        const attachReadRecordTimeRange = (
            records: KeyValueAny[],
            subCommand: number,
            cache: ReadRecordCache,
            lastPackageTime?: number,
        ): KeyValueAny[] => {
            if (records.length === 0) {
                return records;
            }

            // Year responses omit last_package_time_stamp, so use the requested end month as the anchor.
            const timeAnchor = subCommand === recordTypes.year ? (lastPackageTime ?? cache.endTime) : lastPackageTime;
            if (timeAnchor === undefined) {
                return records;
            }

            return records.map((record, index) => {
                let start: number;
                let end: number;
                if (subCommand === recordTypes.year) {
                    const lastPackageUtcSeconds = deviceLocal2000ToUTCSeconds(timeAnchor, cache.offsetSeconds);
                    start =
                        getMonthStartUtcSeconds(lastPackageUtcSeconds, -(records.length - 1 - index), cache.offsetSeconds) -
                        YEAR_2000_IN_UTC +
                        cache.offsetSeconds;
                    end =
                        getMonthStartUtcSeconds(lastPackageUtcSeconds, -(records.length - 2 - index), cache.offsetSeconds) -
                        YEAR_2000_IN_UTC +
                        cache.offsetSeconds;
                } else {
                    let interval = 3600;
                    if (subCommand === recordTypes.day || subCommand === recordTypes.month) {
                        interval = 24 * 3600;
                    }
                    if (subCommand === recordTypes.day || subCommand === recordTypes.month) {
                        end = timeAnchor - (records.length - 1 - index) * interval;
                        start = end - interval;
                    } else {
                        start = timeAnchor - (records.length - 1 - index) * interval;
                        end = start + interval;
                    }
                }

                return {
                    ...record,
                    start: formatRecordTime(start, cache),
                    end: formatRecordTime(end, cache),
                };
            });
        };

        // Publish any records already received if the next packet does not arrive.
        const startReadRecordCacheWithTimeout = (cacheKey: string, cache: ReadRecordCache, publish: Publish): void => {
            clearReadRecordCacheTimeout(cache);
            cache.timeout = setTimeout(() => {
                if (readRecordCaches.get(cacheKey) !== cache) {
                    return;
                }

                readRecordCaches.delete(cacheKey);
                const timeoutRecords =
                    cache.subCommand === recordTypes.year
                        ? attachReadRecordTimeRange(getReadRecordRecords(cache), cache.subCommand, cache)
                        : getReadRecordRecords(cache);
                if (cache.isPagedAllRecordRead) {
                    publish({
                        all_electricity_records: JSON.stringify({
                            type: cache.type,
                            page: cache.requestedPacket ?? 0,
                            total: cache.totalPacket ?? 0,
                            status: "partial",
                            records: timeoutRecords,
                        }),
                    });
                    return;
                }
                if (cache.isPagedRecordRead) {
                    publish({
                        electricity_records: JSON.stringify({
                            type: cache.type,
                            page: cache.requestedPacket ?? 0,
                            total: cache.totalPacket ?? 0,
                            status: "partial",
                            records: timeoutRecords,
                        }),
                    });
                    return;
                }
                publish({electricity_records: JSON.stringify({type: cache.type, status: "partial", records: timeoutRecords})});
            }, readRecordTimeout);
        };

        const sendReadRecordPacket = async (entity: Zh.Endpoint | Zh.Group, cache: ReadRecordCache, packetIndex: number): Promise<void> => {
            const data: number[] = [cache.subCommand];
            cache.requestedPacket = packetIndex;

            if (electricityRecordSubCommands.includes(cache.subCommand)) {
                if (cache.electricalFlag === undefined || cache.startTime === undefined || cache.endTime === undefined) {
                    throw new Error(`Cannot read ${cache.type} packet ${packetIndex}, missing request parameters`);
                }
                data.push(
                    cache.electricalFlag,
                    ...toUInt32LEBytes(cache.startTime),
                    ...toUInt32LEBytes(cache.endTime),
                    ...toUInt16LEBytes(packetIndex),
                );
            } else if (cache.subCommand === energyRecord24hSubCommand) {
                data.push(...toUInt16LEBytes(packetIndex));
            } else {
                throw new Error(`Cannot read ${cache.type} packet ${packetIndex}, unsupported sub command ${cache.subCommand}`);
            }

            await entity.command<typeof clusterName, typeof commandName, SonoffEwelink>(
                clusterName,
                commandName,
                {data},
                {disableDefaultResponse: true, disableResponse: false},
            );
        };

        // The device encodes local wall-clock time as seconds since 2000-01-01.
        const parseRecordTime = (value: unknown, field: string, offsetSeconds: number): number => {
            if (!utils.isString(value)) {
                throw new Error(`Invalid read_electricity_records.${field}, expected ISO 8601 datetime with timezone`);
            }
            const utcSeconds = parseIsoWithOffsetToUtcSeconds(value);
            if (utcSeconds === undefined || utcSeconds < YEAR_2000_IN_UTC) {
                throw new Error(
                    `Invalid read_electricity_records.${field}, expected ISO 8601 datetime with timezone at or after 2000-01-01T00:00:00Z`,
                );
            }
            return utcToDeviceLocal2000Seconds(utcSeconds, offsetSeconds);
        };

        const getRecordTimeOffsetSeconds = (value: unknown, field: string): number => {
            if (!utils.isString(value)) {
                throw new Error(`Invalid read_electricity_records.${field}, expected ISO 8601 datetime with timezone`);
            }
            if (value.endsWith("Z")) {
                return 0;
            }

            const offsetMatch = value.match(/([+-])(\d{2}):(\d{2})$/);
            if (offsetMatch === null) {
                throw new Error(`Invalid read_electricity_records.${field}, expected ISO 8601 datetime with timezone`);
            }

            const offsetHours = Number(offsetMatch[2]);
            const offsetMinutes = Number(offsetMatch[3]);
            if (offsetHours > 23 || offsetMinutes > 59) {
                throw new Error(`Invalid read_electricity_records.${field}, expected a valid timezone offset`);
            }

            const sign = offsetMatch[1] === "+" ? 1 : -1;
            return sign * (offsetHours * 60 + offsetMinutes) * 60;
        };

        const formatRecordTime = (deviceSeconds: number, cache: ReadRecordCache): string => {
            return formatUtcSecondsToIsoWithOffset(deviceLocal2000ToUTCSeconds(deviceSeconds, cache.offsetSeconds), cache.offsetSeconds);
        };

        const readElectricityRecordsExpose = e
            .composite("read_electricity_records", "read_electricity_records", ea.SET)
            .withDescription(`Read electricity${args.withCost ? ", cost" : ""} or power history records from the plug.`)
            .withFeature(e.enum("type", ea.SET, Object.keys(recordTypes)).withDescription("History record type to read."))
            .withFeature(
                e
                    .numeric("page", ea.SET)
                    .withValueMin(0)
                    .withValueMax(0xffff)
                    .withDescription("History page index. Used only by energy_record_24h reads."),
            )
            .withFeature(e.binary("with_energy", ea.SET, true, false).withDescription("Request consumed energy. Used by hour/day/month/year reads."))
            .withFeature(
                e.binary("with_reverse_energy", ea.SET, true, false).withDescription("Request reverse energy. Used by hour/day/month/year reads."),
            );
        if (args.withCost) {
            readElectricityRecordsExpose.withFeature(
                e.binary("with_cost", ea.SET, true, false).withDescription("Request electricity cost. Used by hour/day/month/year reads."),
            );
        }
        readElectricityRecordsExpose
            .withFeature(e.binary("with_timestamp", ea.SET, true, false).withDescription("Request the last timestamp in the response package."))
            .withFeature(
                e
                    .text("start_time", ea.SET)
                    .withDescription("Record start time in ISO 8601 format with timezone. Example: 2026-05-20T12:00:00+08:00."),
            )
            .withFeature(
                e.text("end_time", ea.SET).withDescription("Record end time in ISO 8601 format with timezone. Example: 2026-05-21T12:00:00+08:00."),
            );

        const readAllElectricityRecordsExpose = e
            .composite("read_all_electricity_records", "read_all_electricity_records", ea.SET)
            .withDescription(`Read one page of full electricity${args.withCost ? ", cost" : ""} or reverse energy history records from the plug.`)
            .withFeature(e.enum("type", ea.SET, ["hour", "day"]).withDescription("Full history record type to read."))
            .withFeature(e.numeric("page", ea.SET).withValueMin(0).withValueMax(0xffff).withDescription("History page index to read."))
            .withFeature(e.binary("with_energy", ea.SET, true, false).withDescription("Request consumed energy."))
            .withFeature(e.binary("with_reverse_energy", ea.SET, true, false).withDescription("Request reverse energy."));
        if (args.withCost) {
            readAllElectricityRecordsExpose.withFeature(e.binary("with_cost", ea.SET, true, false).withDescription("Request electricity cost."));
        }
        readAllElectricityRecordsExpose.withFeature(
            e.binary("with_timestamp", ea.SET, true, false).withDescription("Request the last timestamp in the response package."),
        );

        const exposes = [
            readElectricityRecordsExpose,
            readAllElectricityRecordsExpose,
            e.text("electricity_records", ea.STATE).withDescription("Last electricity history response as JSON."),
            e.text("all_electricity_records", ea.STATE).withDescription("Last full electricity history page response as JSON."),
        ];

        const fromZigbee: Fz.Converter<typeof clusterName, SonoffEwelink, ["raw"]>[] = [
            {
                cluster: clusterName,
                type: ["raw"],
                convert: (model, msg, publish) => {
                    if (!(msg.data instanceof Buffer)) {
                        return;
                    }
                    const parsedRawCommand = parseSWVZFRawZclCommand(msg.data);
                    const isServerToClient = (msg.data[0] & 0b1000) !== 0;
                    if (parsedRawCommand?.commandId !== 0x0d || !isServerToClient) {
                        return;
                    }
                    const bytes = Array.from(parsedRawCommand.payload);
                    if (bytes.length === 0) {
                        logger.error("readRecordResp payload is empty", NS);
                        return;
                    }
                    logger.info(`Received readRecordResp with payload: ${bytes.map((b) => b.toString(16).padStart(2, "0")).join(" ")}`, NS);
                    if (bytes.length < 2) {
                        logger.error(`readRecordResp payload too short, expected at least 2 bytes but got ${bytes.length}`, NS);
                        return;
                    }

                    // Payload: sub-command (uint8), status (uint8), followed by record data.
                    const subCommand = bytes[0];
                    const type = recordTypeBySubCommand[subCommand];
                    if (type === undefined) {
                        logger.error(`readRecordResp unknown sub command: ${subCommand}`, NS);
                        return;
                    }

                    const cacheKey = getReadRecordCacheKey(msg.endpoint, subCommand);
                    const status = bytes[1];
                    const cache = readRecordCaches.get(cacheKey);
                    if (cache === undefined) {
                        logger.warning(`Ignoring readRecordResp ${type} because no active read is waiting for it`, NS);
                        return;
                    }

                    if (status !== 0) {
                        logger.error(`readRecordResp failed with status=${status}, type=${type}`, NS);
                        clearReadRecordCache(cacheKey);
                        const property = cache.isPagedAllRecordRead ? "all_electricity_records" : "electricity_records";
                        publish({[property]: JSON.stringify({type, status: "failed", status_code: status})});
                        return;
                    }

                    const responseData = bytes.slice(2);
                    let totalPacket: number | undefined;
                    let currentPacket: number | undefined;
                    let lastPackageTime: number | undefined;
                    const records: KeyValueAny[] = [];
                    let packetElectricalFlag: number | undefined;

                    if (electricityRecordSubCommands.includes(subCommand)) {
                        if (responseData.length < 5) {
                            logger.error(`readRecordResp ${type} payload too short, expected at least 5 bytes but got ${responseData.length}`, NS);
                            return;
                        }

                        const electricalFlag = responseData[0];
                        packetElectricalFlag = electricalFlag;
                        // electricalFlag: bit 0 energy, bit 1 reverse energy, bit 2 cost, bit 3 trailing timestamp.
                        const withEnergy = (electricalFlag & 0b0001) !== 0;
                        const withReverseEnergy = (electricalFlag & 0b0010) !== 0;
                        const withCost = (electricalFlag & 0b0100) !== 0;
                        const withTimestamp = (electricalFlag & 0b1000) !== 0;
                        const valueByteLength = 4;
                        const recordByteLength =
                            (withEnergy ? valueByteLength : 0) + (withReverseEnergy ? valueByteLength : 0) + (withCost ? valueByteLength : 0);

                        totalPacket = readUInt16LE(responseData, 1);
                        currentPacket = readUInt16LE(responseData, 3);

                        if (recordByteLength === 0) {
                            logger.error(`readRecordResp ${type} has no requested value fields`, NS);
                        } else {
                            let dataEndIndex = responseData.length;
                            // Year responses omit the timestamp; otherwise bit 3 reserves the last four bytes for it.
                            if (withTimestamp && subCommand !== recordTypes.year && dataEndIndex >= 9) {
                                dataEndIndex -= 4;
                                const packetLastPackageTime = readUInt32LE(responseData, dataEndIndex);
                                if (packetLastPackageTime !== 0) {
                                    lastPackageTime = packetLastPackageTime;
                                }
                            }

                            let index = 5;
                            while (index + recordByteLength <= dataEndIndex) {
                                const record: KeyValueAny = {};
                                if (withEnergy) {
                                    record.energy = readUInt32LE(responseData, index);
                                    index += valueByteLength;
                                }
                                if (withReverseEnergy) {
                                    record.reverse_energy = readUInt32LE(responseData, index);
                                    index += valueByteLength;
                                }
                                if (withCost) {
                                    record.cost = readUInt32LE(responseData, index) / 100;
                                    index += valueByteLength;
                                }
                                records.push(record);
                            }
                            if (index < dataEndIndex) {
                                logger.warning(
                                    `readRecordResp ${type} packet=${currentPacket} has ${dataEndIndex - index} leftover bytes, ` +
                                        `expected ${recordByteLength} bytes per record`,
                                    NS,
                                );
                            }
                        }
                    } else {
                        logger.error(`readRecordResp unknown sub command: ${subCommand}`, NS);
                        return;
                    }

                    // Ignore stale and out-of-order packets from earlier reads.
                    if (currentPacket === undefined || totalPacket === undefined) {
                        logger.error(`readRecordResp ${type} is missing packet indexes`, NS);
                        return;
                    }
                    if (totalPacket === 0 || currentPacket >= totalPacket) {
                        logger.warning(`Ignoring readRecordResp ${type} packet=${currentPacket}, total packets=${totalPacket}`, NS);
                        return;
                    }
                    if (currentPacket !== cache.requestedPacket) {
                        logger.warning(`Ignoring readRecordResp ${type} packet=${currentPacket}, expected packet=${cache.requestedPacket}`, NS);
                        return;
                    }
                    if (packetElectricalFlag !== undefined && cache.electricalFlag !== undefined && packetElectricalFlag !== cache.electricalFlag) {
                        logger.warning(
                            `Ignoring readRecordResp ${type} packet=${currentPacket} with unexpected electrical flag ${packetElectricalFlag}`,
                            NS,
                        );
                        return;
                    }
                    if (
                        lastPackageTime !== undefined &&
                        (electricityRecordSubCommands.includes(cache.subCommand) || cache.subCommand === energyRecord24hSubCommand) &&
                        cache.startTime !== undefined &&
                        cache.endTime !== undefined &&
                        !(cache.startTime === readAllRecordTime && cache.endTime === readAllRecordTime) &&
                        (lastPackageTime < cache.startTime || lastPackageTime > cache.endTime)
                    ) {
                        // The timestamp marks the packet boundary, which is not always the final record's start.
                        logger.warning(
                            `readRecordResp unexpected last timestamp ${cache.type} packet=${currentPacket} has ` +
                                `${formatRecordTime(lastPackageTime, cache)}, expected between ` +
                                `${formatRecordTime(cache.startTime, cache)} and ` +
                                `${formatRecordTime(cache.endTime, cache)}`,
                            NS,
                        );
                    }

                    clearReadRecordCacheTimeout(cache);
                    // Day/month timestamps are record end times; the other types report record start times.
                    cache.totalPacket = totalPacket;
                    const packetRecords = attachReadRecordTimeRange(records, subCommand, cache, lastPackageTime);
                    cache.recordsByPacket.set(currentPacket, packetRecords);

                    if (cache.isPagedAllRecordRead) {
                        clearReadRecordCache(cacheKey);
                        logger.info(
                            `readRecordResp ${type} paged packet ${currentPacket}/${totalPacket - 1}${getRecordsTimeRangeLog(packetRecords)}, ` +
                                `publishing ${packetRecords.length} records`,
                            NS,
                        );
                        publish({
                            all_electricity_records: JSON.stringify({
                                type,
                                page: currentPacket,
                                total: totalPacket,
                                records: packetRecords,
                            }),
                        });
                        return;
                    }
                    if (cache.isPagedRecordRead) {
                        clearReadRecordCache(cacheKey);
                        logger.info(
                            `readRecordResp ${type} paged packet ${currentPacket}/${totalPacket - 1}${getRecordsTimeRangeLog(packetRecords)}, ` +
                                `publishing ${packetRecords.length} records`,
                            NS,
                        );
                        publish({
                            electricity_records: JSON.stringify({
                                type,
                                page: currentPacket,
                                total: totalPacket,
                                records: packetRecords,
                            }),
                        });
                        return;
                    }

                    if (currentPacket + 1 < totalPacket) {
                        const nextPacket = currentPacket + 1;
                        logger.info(
                            `readRecordResp ${type} packet ${currentPacket}/${totalPacket - 1}${getRecordsTimeRangeLog(packetRecords)}, ` +
                                `requesting packet ${nextPacket}`,
                            NS,
                        );
                        setTimeout(() => {
                            if (readRecordCaches.get(cacheKey) !== cache) {
                                return;
                            }
                            sendReadRecordPacket(msg.endpoint, cache, nextPacket)
                                .then(() => startReadRecordCacheWithTimeout(cacheKey, cache, publish))
                                .catch((error) => {
                                    clearReadRecordCache(cacheKey);
                                    logger.error(`readRecordResp failed to request next packet for ${type}: ${String(error)}`, NS);
                                    publish({electricity_records: JSON.stringify({type, status: "failed", error: String(error)})});
                                });
                        }, 0);
                        return;
                    }

                    clearReadRecordCache(cacheKey);
                    const collectedRecords =
                        subCommand === recordTypes.year
                            ? attachReadRecordTimeRange(getReadRecordRecords(cache), subCommand, cache, lastPackageTime)
                            : getReadRecordRecords(cache);
                    const publishedRecords = subCommand === recordTypes.year ? collectedRecords.slice(0, 12) : collectedRecords;
                    logger.info(
                        `readRecordResp ${type} final packet ${currentPacket}/${totalPacket - 1}${getRecordsTimeRangeLog(publishedRecords)}, ` +
                            `publishing ${publishedRecords.length} records`,
                        NS,
                    );
                    const publishedPayload: KeyValueAny = {
                        type,
                        records: publishedRecords,
                    };
                    if (cache.startTime !== undefined) publishedPayload.start = formatRecordTime(cache.startTime, cache);
                    if (cache.endTime !== undefined) publishedPayload.end = formatRecordTime(cache.endTime, cache);
                    publish({electricity_records: JSON.stringify(publishedPayload)});
                },
            },
        ];

        const toZigbee: Tz.Converter[] = [
            {
                key: ["read_electricity_records"],
                convertSet: async (entity, key, value, meta) => {
                    utils.assertObject(value, key);
                    const payload = value as KeyValueAny;
                    const subCommand = recordTypes[payload.type as keyof typeof recordTypes];
                    if (subCommand === undefined) {
                        throw new Error(`Invalid ${key}.type, expected one of: ${Object.keys(recordTypes).join(", ")}`);
                    }
                    if (!utils.isEndpoint(entity)) {
                        throw new Error(`${key} can only be used on a device endpoint`);
                    }
                    let offsetSeconds = getRuntimeLocalOffsetSeconds(Math.floor(Date.now() / 1000));

                    const cache: ReadRecordCache = {
                        type: payload.type as RecordType,
                        subCommand,
                        recordsByPacket: new Map<number, KeyValueAny[]>(),
                        offsetSeconds,
                    };
                    if (electricityRecordSubCommands.includes(subCommand)) {
                        const withEnergy = payload.with_energy;
                        const withReverseEnergy = payload.with_reverse_energy;
                        const withCost = args.withCost ? payload.with_cost : false;
                        const withTimestamp = payload.with_timestamp;
                        if (!utils.isBoolean(withEnergy)) throw new Error(`Invalid ${key}.with_energy, expected boolean`);
                        if (!utils.isBoolean(withReverseEnergy)) throw new Error(`Invalid ${key}.with_reverse_energy, expected boolean`);
                        if (args.withCost && !utils.isBoolean(withCost)) throw new Error(`Invalid ${key}.with_cost, expected boolean`);
                        if (!utils.isBoolean(withTimestamp)) throw new Error(`Invalid ${key}.with_timestamp, expected boolean`);
                        if (!withEnergy && !withReverseEnergy && !withCost) {
                            const supportedFields = args.withCost
                                ? "with_energy, with_reverse_energy or with_cost"
                                : "with_energy or with_reverse_energy";
                            throw new Error(`Invalid ${key}, at least one of ${supportedFields} must be true`);
                        }

                        const startOffsetSeconds = getRecordTimeOffsetSeconds(payload.start_time, "start_time");
                        const endOffsetSeconds = getRecordTimeOffsetSeconds(payload.end_time, "end_time");
                        if (startOffsetSeconds !== endOffsetSeconds) {
                            throw new Error(`Invalid ${key}, start_time and end_time must use the same timezone offset`);
                        }
                        offsetSeconds = startOffsetSeconds;
                        cache.offsetSeconds = offsetSeconds;
                        const startTime = parseRecordTime(payload.start_time, "start_time", offsetSeconds);
                        const endTime = parseRecordTime(payload.end_time, "end_time", offsetSeconds);
                        if (endTime < startTime) {
                            throw new Error(`Invalid ${key}.end_time, expected end_time to be greater than or equal to start_time`);
                        }

                        const electricalFlag =
                            (withEnergy ? 0b0001 : 0) | (withReverseEnergy ? 0b0010 : 0) | (withCost ? 0b0100 : 0) | (withTimestamp ? 0b1000 : 0);
                        cache.electricalFlag = electricalFlag;
                        cache.startTime = startTime;
                        cache.endTime = endTime;
                    }
                    const page = payload.page ?? 0;

                    const cacheKey = getReadRecordCacheKey(entity, subCommand);
                    // A new read replaces an unfinished read of the same type.
                    clearReadRecordCache(cacheKey);
                    readRecordCaches.set(cacheKey, cache);
                    try {
                        const firstPacket = cache.isPagedRecordRead ? page : 0;
                        await sendReadRecordPacket(entity, cache, firstPacket);
                        startReadRecordCacheWithTimeout(cacheKey, cache, meta.publish);
                    } catch (error) {
                        clearReadRecordCache(cacheKey);
                        throw error;
                    }

                    return {state: {[key]: payload}};
                },
            },
            {
                key: ["read_all_electricity_records"],
                convertSet: async (entity, key, value, meta) => {
                    utils.assertObject(value, key);
                    const payload = value as KeyValueAny;
                    const subCommand = recordTypes[payload.type as keyof typeof recordTypes];
                    if (subCommand === undefined || !["hour", "day"].includes(String(payload.type))) {
                        throw new Error(`Invalid ${key}.type, expected one of: hour, day`);
                    }
                    if (!utils.isEndpoint(entity)) {
                        throw new Error(`${key} can only be used on a device endpoint`);
                    }
                    const offsetSeconds = getRuntimeLocalOffsetSeconds(Math.floor(Date.now() / 1000));
                    const withEnergy = payload.with_energy;
                    const withReverseEnergy = payload.with_reverse_energy;
                    const withCost = args.withCost ? payload.with_cost : false;
                    const withTimestamp = payload.with_timestamp;
                    if (!utils.isBoolean(withEnergy)) throw new Error(`Invalid ${key}.with_energy, expected boolean`);
                    if (!utils.isBoolean(withReverseEnergy)) throw new Error(`Invalid ${key}.with_reverse_energy, expected boolean`);
                    if (args.withCost && !utils.isBoolean(withCost)) throw new Error(`Invalid ${key}.with_cost, expected boolean`);
                    if (!utils.isBoolean(withTimestamp)) throw new Error(`Invalid ${key}.with_timestamp, expected boolean`);
                    if (!withEnergy && !withReverseEnergy && !withCost) {
                        const supportedFields = args.withCost
                            ? "with_energy, with_reverse_energy or with_cost"
                            : "with_energy or with_reverse_energy";
                        throw new Error(`Invalid ${key}, at least one of ${supportedFields} must be true`);
                    }
                    const page = payload.page;
                    if (typeof page !== "number" || !Number.isInteger(page) || page < 0 || page > 0xffff) {
                        throw new Error(`Invalid ${key}.page, expected integer between 0 and 65535`);
                    }

                    const electricalFlag =
                        (withEnergy ? 0b0001 : 0) | (withReverseEnergy ? 0b0010 : 0) | (withCost ? 0b0100 : 0) | (withTimestamp ? 0b1000 : 0);
                    const cache: ReadRecordCache = {
                        type: payload.type as RecordType,
                        subCommand,
                        recordsByPacket: new Map<number, KeyValueAny[]>(),
                        offsetSeconds,
                        electricalFlag,
                        // Full-history page reads require both time fields to be 0xffffffff.
                        startTime: readAllRecordTime,
                        endTime: readAllRecordTime,
                        isPagedAllRecordRead: true,
                    };

                    const cacheKey = getReadRecordCacheKey(entity, subCommand);
                    clearReadRecordCache(cacheKey);
                    readRecordCaches.set(cacheKey, cache);
                    try {
                        await sendReadRecordPacket(entity, cache, page);
                        startReadRecordCacheWithTimeout(cacheKey, cache, meta.publish);
                    } catch (error) {
                        clearReadRecordCache(cacheKey);
                        throw error;
                    }

                    return {state: {[key]: payload}};
                },
            },
        ];

        return {
            exposes: exposes,
            fromZigbee,
            toZigbee,
            isModernExtend: true,
        };
    },
    /** SS-Z2N: manual measurement refresh command. */
    ssZ2nRefreshMeasurements: (): ModernExtend => ({
        exposes: [
            e
                .enum("refresh_measurements", ea.SET, ["refresh"])
                .withDescription(
                    "Click Refresh to take new soil temperature and moisture measurements. The device will report the latest readings once the measurements are complete.",
                ),
        ],
        toZigbee: [
            {
                key: ["refresh_measurements"],
                convertSet: async (entity, key, value, meta) => {
                    await entity.command<"customClusterEwelink", "refreshMeasurements", SonoffSsZ2n>(
                        "customClusterEwelink",
                        "refreshMeasurements",
                        {},
                        utils.getOptions(meta.mapped, entity),
                    );
                    return {state: {refresh_measurements: value}};
                },
            },
        ],
        isModernExtend: true,
    }),
};

// Convert 0 (or non-finite) temporaryModeTemp to null for timer_mode_target_temp, as 0 indicates
// "no timer target temperature set" and would be outside the valid range of 4-35°C, causing Home Assistant
// validation errors. Returning null (instead of undefined) also clears any stale 0 in Z2M's cached state.
// See: https://github.com/Koenkk/zigbee-herdsman-converters/issues/12847 and #14068
const trvzbTimerModeTempFzConvert: Fz.Converter<"customSonoffTrvzb", SonoffTrvzb, ["attributeReport", "readResponse"]>["convert"] = (
    model,
    msg,
    publish,
    options,
    meta,
) => {
    const value = msg.data["temporaryModeTemp"];
    if (value !== undefined) {
        const numericValue = Number(value);
        if (!Number.isFinite(numericValue) || numericValue === 0) {
            return {timer_mode_target_temp: null};
        }
        return {timer_mode_target_temp: numericValue / 100};
    }
    return undefined;
};

/**
 * SS-Z2N: classify a measurement against the configured comfort thresholds.
 * Values equal to the minimum or the maximum are classified as `Normal`.
 */
const ssZ2nClassifyStatus = (value: unknown, min: unknown, max: unknown): "Low" | "Normal" | "High" | undefined => {
    if (typeof value !== "number" || typeof min !== "number" || typeof max !== "number") {
        return undefined;
    }

    return value < min ? "Low" : value > max ? "High" : "Normal";
};

/**
 * SS-Z2N: comfort threshold convertSet that validates min/max ordering and keeps the derived status in sync.
 * Designed for use with `m.numeric({ tzConvertSet: ... })`.
 */
const ssZ2nThresholdConvertSet = (args: {
    attribute: keyof SonoffSsZ2n["attributes"];
    statusKey: string;
    pairKey: string;
    measureKey: string;
    isMin: boolean;
}): Tz.Converter["convertSet"] => {
    const {attribute, statusKey, pairKey, measureKey, isMin} = args;

    return async (entity, key, value, meta) => {
        utils.assertNumber(value, key);

        const cachedPair = meta.state?.[pairKey];
        if (typeof cachedPair === "number") {
            const inverted = isMin ? value >= cachedPair : value <= cachedPair;
            if (inverted) {
                const current = meta.state?.[key];
                if (typeof current === "number") {
                    // z2m only logs converter errors, so the control would keep the rejected value.
                    // The frontend merges device state with a 250 ms debounce, so the publishes have to be
                    // spaced out, otherwise they collapse into one update equal to the current value.
                    await meta.publish({[key]: value});
                    await new Promise((resolve) => setTimeout(resolve, 400));
                    await meta.publish({[key]: current});
                }
                // The frontend shows the content of the last parenthesis of this message as a toast, so the
                // sentence sits inside it. Keep it free of nested parentheses.
                throw new Error(
                    isMin ? `invalid threshold (${key} must be lower than ${pairKey})` : `invalid threshold (${key} must be higher than ${pairKey})`,
                );
            }
        }

        await entity.write<"customClusterEwelink", SonoffSsZ2n>("customClusterEwelink", {[attribute]: Math.round(value * 100)} as Partial<
            SonoffSsZ2n["attributes"]
        >);

        const status = ssZ2nClassifyStatus(meta.state?.[measureKey], isMin ? value : cachedPair, isMin ? cachedPair : value);

        return {state: status === undefined ? {[key]: value} : {[key]: value, [statusKey]: status}};
    };
};

/**
 * SS-Z2N: frost risk classification, `Risk` below the configured frost protection threshold.
 */
const ssZ2nClassifyFrostRisk = (value: unknown, threshold: unknown): "Risk" | "Normal" | undefined => {
    if (typeof value !== "number" || typeof threshold !== "number") {
        return undefined;
    }

    return value < threshold ? "Risk" : "Normal";
};

/**
 * SS-Z2N: frost protection threshold convertSet that keeps the derived frost risk status in sync.
 */
const ssZ2nFrostThresholdConvertSet: Tz.Converter["convertSet"] = async (entity, key, value, meta) => {
    utils.assertNumber(value, key);
    await entity.write<"customClusterEwelink", SonoffSsZ2n>("customClusterEwelink", {frostProtectionTemperature: Math.round(value * 100)});

    const status = ssZ2nClassifyFrostRisk(meta.state?.temperature, value);

    return {state: status === undefined ? {[key]: value} : {[key]: value, frost_risk_status: status}};
};

export const definitions: DefinitionWithExtend[] = [
    {
        zigbeeModel: ["NSPanelP-Router", "Cuber ZLI Router"],
        model: "NSPanelP-Router",
        vendor: "SONOFF",
        description: "Router",
        fromZigbee: [fz.linkquality_from_basic],
        toZigbee: [],
        exposes: [],
    },
    {
        zigbeeModel: ["BASICZBR3"],
        model: "BASICZBR3",
        vendor: "SONOFF",
        description: "Zigbee smart switch",
        // configureReporting fails for this device
        extend: [m.onOff({powerOnBehavior: false, skipDuplicateTransaction: true, configureReporting: false})],
    },
    {
        zigbeeModel: ["ZBMINI-L"],
        model: "ZBMINI-L",
        vendor: "SONOFF",
        description: "Zigbee smart switch (no neutral)",
        extend: [m.onOff()],
        ota: true,
        configure: async (device, coordinatorEndpoint) => {
            // Unbind genPollCtrl to prevent device from sending checkin message.
            // Zigbee-herdsmans responds to the checkin message which causes the device
            // to poll slower.
            // https://github.com/Koenkk/zigbee2mqtt/issues/11676
            const endpoint = device.getEndpoint(1);
            if (endpoint.binds.some((b) => b.cluster.name === "genPollCtrl")) {
                await device.getEndpoint(1).unbind("genPollCtrl", coordinatorEndpoint);
            }
            device.powerSource = "Mains (single phase)";
            device.save();
        },
    },
    {
        zigbeeModel: ["ZBMINIL2"],
        model: "ZBMINIL2",
        vendor: "SONOFF",
        description: "Zigbee smart switch (no neutral)",
        extend: [
            m.onOff(),
            sonoffExtend.addCustomClusterEwelink(),
            withConditionalExpose(
                sonoffExtend.externalSwitchTriggerMode({values: ["edge", "pulse"]}),
                featureGates.zbminil2_external_switch_trigger_mode,
            ),
        ],
        ota: true,
        configure: async (device, coordinatorEndpoint) => {
            // Unbind genPollCtrl to prevent device from sending checkin message.
            // Zigbee-herdsmans responds to the checkin message which causes the device
            // to poll slower.
            // https://github.com/Koenkk/zigbee2mqtt/issues/11676
            const endpoint = device.getEndpoint(1);
            if (endpoint.binds.some((b) => b.cluster.name === "genPollCtrl")) {
                await device.getEndpoint(1).unbind("genPollCtrl", coordinatorEndpoint);
            }
            // Bind and read the external switch trigger type when supported by the firmware (0xFC11/0x0016,
            // factory default 0x00 = edge trigger, i.e. rocker switch; 0x01 = pulse trigger, i.e. momentary switch).
            if (featureGates.zbminil2_external_switch_trigger_mode(device)) {
                await reporting.bind(endpoint, coordinatorEndpoint, ["customClusterEwelink"]);
                await endpoint.read<"customClusterEwelink", SonoffEwelink>("customClusterEwelink", ["externalTriggerMode"], defaultResponseOptions);
            }
            device.powerSource = "Mains (single phase)";
            device.save();
        },
    },
    {
        zigbeeModel: ["01MINIZB"],
        model: "ZBMINI",
        vendor: "SONOFF",
        description: "Zigbee two way smart switch",
        extend: [m.onOff({powerOnBehavior: false}), m.forcePowerSource({powerSource: "Mains (single phase)"})],
    },
    {
        zigbeeModel: ["S31 Lite zb"],
        model: "S31ZB",
        vendor: "SONOFF",
        description: "Zigbee smart plug (US version)",
        extend: [m.onOff({powerOnBehavior: false, skipDuplicateTransaction: true, configureReporting: false})],
        configure: async (device, coordinatorEndpoint) => {
            // Device does not support configureReporting for onOff, therefore just bind here.
            // https://github.com/Koenkk/zigbee2mqtt/issues/20618
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff"]);
        },
    },
    {
        fingerprint: [
            // ModelID is from the temperature/humidity sensor (SNZB-02) but this is SNZB-04, wrong modelID in firmware?
            // https://github.com/Koenkk/zigbee-herdsman-converters/issues/1449
            {
                type: "EndDevice",
                manufacturerName: "eWeLink",
                modelID: "TH01",
                endpoints: [{ID: 1, profileID: 260, deviceID: 1026, inputClusters: [0, 3, 1280, 1], outputClusters: [3]}],
            },
        ],
        zigbeeModel: ["DS01", "SNZB-04", "CK-TLSR8656-SS5-01(7003)"],
        model: "SNZB-04",
        vendor: "SONOFF",
        whiteLabel: [
            {vendor: "eWeLink", model: "RHK06"},
            {
                vendor: "eWeLink",
                model: "SNZB-04_eWeLink",
                fingerprint: [{modelID: "SNZB-04", manufacturerName: "eWeLink"}],
            },
            {
                vendor: "eWeLink",
                model: "CK-TLSR8656-SS5-01(7003)",
                fingerprint: [{modelID: "CK-TLSR8656-SS5-01(7003)", manufacturerName: "eWeLink"}],
            },
            tuya.whitelabel("Tuya", "WL-19DWZ", "Contact sensor", ["_TZ3000_n2egfsli"]),
            // Some batches report the manufacturer name as "Zbeacon" instead of "zbeacon"; fingerprints are
            // compared case-sensitively, so both spellings are needed for the same whitelabel.
            tuya.whitelabel("zbeacon", "DS01", "Contact sensor", ["zbeacon", "Zbeacon"]),
        ],
        description: "Contact sensor",
        extend: [ewelinkBattery(), m.iasZoneAlarm({zoneType: "contact", zoneAttributes: ["alarm_1", "battery_low"]})],
    },
    {
        zigbeeModel: ["WB01", "WB-01", "SNZB-01", "CK-TLSR8656-SS5-01(7000)"],
        model: "SNZB-01",
        vendor: "SONOFF",
        whiteLabel: [
            {vendor: "eWeLink", model: "RHK07"},
            {
                vendor: "eWeLink",
                model: "SNZB-01_eWeLink",
                fingerprint: [{modelID: "SNZB-01", manufacturerName: "eWeLink"}],
            },
            {
                vendor: "eWeLink",
                model: "CK-TLSR8656-SS5-01(7000)",
                fingerprint: [{modelID: "CK-TLSR8656-SS5-01(7000)", manufacturerName: "eWeLink"}],
            },
        ],
        description: "Wireless button",
        extend: [ewelinkBattery()],
        exposes: [e.action(["single", "double", "long"])],
        fromZigbee: [fz.ewelink_action],
        toZigbee: [],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff"]);
        },
    },
    {
        zigbeeModel: ["KF01", "KF-01"],
        model: "SNZB-01-KF",
        vendor: "SONOFF",
        description: "Wireless button",
        extend: [ewelinkBattery()],
        exposes: [e.action(["off", "single"])],
        fromZigbee: [fz.command_status_change_notification_action],
        toZigbee: [],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["ssIasZone"]);
        },
    },
    {
        fingerprint: [
            // ModelID is from the button (SNZB-01) but this is SNZB-02, wrong modelID in firmware?
            // https://github.com/Koenkk/zigbee2mqtt/issues/4338
            {
                type: "EndDevice",
                manufacturerName: "eWeLink",
                modelID: "WB01",
                endpoints: [{ID: 1, profileID: 260, deviceID: 770, inputClusters: [0, 3, 1026, 1029, 1], outputClusters: [3]}],
            },
            {
                type: "EndDevice",
                manufacturerName: "eWeLink",
                modelID: "66666",
                endpoints: [{ID: 1, profileID: 260, deviceID: 770, inputClusters: [0, 3, 1026, 1029, 1], outputClusters: [3]}],
            },
            {
                type: "EndDevice",
                manufacturerName: "eWeLink",
                modelID: "DS01",
                endpoints: [{ID: 1, profileID: 260, deviceID: 770, inputClusters: [0, 3, 1026, 1029, 1], outputClusters: [3]}],
            },
            {
                type: "EndDevice",
                manufacturerName: "Zbeacon",
                modelID: "TH01",
            },
        ],
        zigbeeModel: ["TH01", "SNZB-02", "CK-TLSR8656-SS5-01(7014)"],
        model: "SNZB-02",
        vendor: "SONOFF",
        whiteLabel: [
            {vendor: "eWeLink", model: "RHK08"},
            {
                vendor: "eWeLink",
                model: "SNZB-02_eWeLink",
                fingerprint: [{modelID: "SNZB-02", manufacturerName: "eWeLink"}],
            },
            {
                vendor: "eWeLink",
                model: "CK-TLSR8656-SS5-01(7014)",
                fingerprint: [{modelID: "CK-TLSR8656-SS5-01(7014)", manufacturerName: "eWeLink"}],
            },
            {
                vendor: "Zbeacon",
                model: "TH01",
                fingerprint: [{modelID: "TH01", manufacturerName: "Zbeacon"}],
            },
        ],
        description: "Temperature and humidity sensor",
        exposes: [e.battery(), e.temperature(), e.humidity(), e.battery_voltage()],
        fromZigbee: [fzLocal.SNZB02_temperature, fz.humidity, fz.battery],
        toZigbee: [],
        configure: async (device, coordinatorEndpoint) => {
            device.powerSource = "Battery";
            device.save();
            try {
                const endpoint = device.getEndpoint(1);
                const bindClusters = ["msTemperatureMeasurement", "msRelativeHumidity", "genPowerCfg"];
                await reporting.bind(endpoint, coordinatorEndpoint, bindClusters);
                await reporting.temperature(endpoint, {min: 30, max: 3600, change: 20});
                await reporting.humidity(endpoint, {min: 30, max: constants.repInterval.HOUR, change: 100});
                await reporting.batteryVoltage(endpoint, {min: 3600, max: constants.repInterval.MAX});
                await reporting.batteryPercentageRemaining(endpoint, {min: 3600, max: 65000});
            } catch (e) {
                /* Not required for all: https://github.com/Koenkk/zigbee2mqtt/issues/5562 */
                logger.error(`Configure failed: ${e}`, NS);
            }
        },
    },
    {
        zigbeeModel: ["Dongle-PMG24_ZBRouter"],
        model: "Dongle-PMG24",
        vendor: "SONOFF",
        description: "Zigbee Dongle Plus MG24 (EFR32MG24) with router firmware",
        fromZigbee: [fz.linkquality_from_basic],
        toZigbee: [],
        exposes: [],
    },
    {
        zigbeeModel: ["SNZB-02D"],
        model: "SNZB-02D",
        vendor: "SONOFF",
        description: "Temperature and humidity sensor with screen",
        ota: true,
        extend: [
            m.deviceAddCustomCluster("customSonoffSnzb02d", {
                name: "customSonoffSnzb02d",
                ID: 0xfc11,
                attributes: {
                    comfortTemperatureMax: {name: "comfortTemperatureMax", ID: 0x0003, type: Zcl.DataType.INT16, write: true, min: -32768},
                    comfortTemperatureMin: {name: "comfortTemperatureMin", ID: 0x0004, type: Zcl.DataType.INT16, write: true, min: -32768},
                    comfortHumidityMin: {name: "comfortHumidityMin", ID: 0x0005, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    comfortHumidityMax: {name: "comfortHumidityMax", ID: 0x0006, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    temperatureUnits: {name: "temperatureUnits", ID: 0x0007, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    temperatureCalibration: {name: "temperatureCalibration", ID: 0x2003, type: Zcl.DataType.INT16, write: true, min: -32768},
                    humidityCalibration: {name: "humidityCalibration", ID: 0x2004, type: Zcl.DataType.INT16, write: true, min: -32768},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.battery(),
            m.temperature(),
            m.humidity(),
            m.bindCluster({cluster: "genPollCtrl", clusterType: "input"}),
            m.numeric<"customSonoffSnzb02d", SonoffSnzb02d>({
                name: "comfort_temperature_min",
                homeassistant: {name: "Comfort temperature min"},
                cluster: "customSonoffSnzb02d",
                attribute: "comfortTemperatureMin",
                entityCategory: "config",
                description:
                    "Minimum temperature that is considered comfortable. The device will display ❄️ when the temperature is lower than this value. Note: wake up the device by pressing the button on the back before changing this value.",
                valueMin: -10,
                valueMax: 60,
                scale: 100,
                valueStep: 0.1,
                unit: "°C",
            }),
            m.numeric<"customSonoffSnzb02d", SonoffSnzb02d>({
                name: "comfort_temperature_max",
                homeassistant: {name: "Comfort temperature max"},
                cluster: "customSonoffSnzb02d",
                attribute: "comfortTemperatureMax",
                entityCategory: "config",
                description:
                    "Maximum temperature that is considered comfortable. The device will display 🔥 when the temperature is higher than this value. Note: wake up the device by pressing the button on the back before changing this value.",
                valueMin: -10,
                valueMax: 60,
                scale: 100,
                valueStep: 0.1,
                unit: "°C",
            }),
            m.numeric<"customSonoffSnzb02d", SonoffSnzb02d>({
                name: "comfort_humidity_min",
                cluster: "customSonoffSnzb02d",
                attribute: "comfortHumidityMin",
                entityCategory: "config",
                description:
                    "Minimum relative humidity that is considered comfortable. The device will display ☀️ when the humidity is lower than this value. Note: wake up the device by pressing the button on the back before changing this value.",
                valueMin: 5,
                valueMax: 95,
                scale: 100,
                valueStep: 0.1,
                unit: "%",
            }),
            m.numeric<"customSonoffSnzb02d", SonoffSnzb02d>({
                name: "comfort_humidity_max",
                cluster: "customSonoffSnzb02d",
                attribute: "comfortHumidityMax",
                entityCategory: "config",
                description:
                    "Maximum relative humidity that is considered comfortable. The device will display 💧 when the humidity is higher than this value. Note: wake up the device by pressing the button on the back before changing this value.",
                valueMin: 5,
                valueMax: 95,
                scale: 100,
                valueStep: 0.1,
                unit: "%",
            }),
            m.enumLookup<"customSonoffSnzb02d", SonoffSnzb02d>({
                name: "temperature_units",
                lookup: {celsius: 0, fahrenheit: 1},
                cluster: "customSonoffSnzb02d",
                attribute: "temperatureUnits",
                entityCategory: "config",
                description:
                    "The unit of the temperature displayed on the device screen. Note: wake up the device by pressing the button on the back before changing this value.",
            }),
            m.numeric<"customSonoffSnzb02d", SonoffSnzb02d>({
                name: "temperature_calibration",
                cluster: "customSonoffSnzb02d",
                attribute: "temperatureCalibration",
                entityCategory: "config",
                description: "Offset to add/subtract to the reported temperature",
                valueMin: -50,
                valueMax: 50,
                scale: 100,
                valueStep: 0.1,
                unit: "°C",
            }),
            m.numeric<"customSonoffSnzb02d", SonoffSnzb02d>({
                name: "humidity_calibration",
                cluster: "customSonoffSnzb02d",
                attribute: "humidityCalibration",
                entityCategory: "config",
                description: "Offset to add/subtract to the reported relative humidity",
                valueMin: -50,
                valueMax: 50,
                scale: 100,
                valueStep: 0.1,
                unit: "%",
            }),
        ],
    },
    {
        zigbeeModel: ["SNZB-02LD"],
        model: "SNZB-02LD",
        vendor: "SONOFF",
        description: "Waterproof (IP65) sensor with screen and probe temperature detection",
        ota: true,
        extend: [
            m.deviceAddCustomCluster("customSonoffSnzb02ld", {
                name: "customSonoffSnzb02ld",
                ID: 0xfc11,
                attributes: {
                    temperatureUnits: {name: "temperatureUnits", ID: 0x0007, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    temperatureCalibration: {name: "temperatureCalibration", ID: 0x2003, type: Zcl.DataType.INT16, write: true, min: -32768},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.battery(),
            m.temperature({reporting: {min: 5, max: 3600, change: 20}}),
            m.bindCluster({cluster: "genPollCtrl", clusterType: "input"}),
            m.enumLookup<"customSonoffSnzb02ld", SonoffSnzb02ld>({
                name: "temperature_units",
                lookup: {celsius: 0, fahrenheit: 1},
                cluster: "customSonoffSnzb02ld",
                attribute: "temperatureUnits",
                entityCategory: "config",
                description:
                    "The unit of the temperature displayed on the device screen. Note: wake up the device by pressing the button on the back before changing this value.",
            }),
            m.numeric<"customSonoffSnzb02ld", SonoffSnzb02ld>({
                name: "temperature_calibration",
                cluster: "customSonoffSnzb02ld",
                attribute: "temperatureCalibration",
                entityCategory: "config",
                description: "Offset to add/subtract to the reported temperature",
                valueMin: -50,
                valueMax: 50,
                scale: 100,
                valueStep: 0.1,
                unit: "°C",
            }),
        ],
    },
    {
        zigbeeModel: ["SNZB-02WD"],
        model: "SNZB-02WD",
        vendor: "SONOFF",
        description: "Waterproof (IP65) temperature and humidity sensor with screen",
        ota: true,
        extend: [
            m.deviceAddCustomCluster("customSonoffSnzb02wd", {
                name: "customSonoffSnzb02wd",
                ID: 0xfc11,
                attributes: {
                    temperatureUnits: {name: "temperatureUnits", ID: 0x0007, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    temperatureCalibration: {name: "temperatureCalibration", ID: 0x2003, type: Zcl.DataType.INT16, write: true, min: -32768},
                    humidityCalibration: {name: "humidityCalibration", ID: 0x2004, type: Zcl.DataType.INT16, write: true, min: -32768},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.battery({voltage: true, voltageReporting: true}),
            m.temperature({reporting: {min: 5, max: 3600, change: 20}}),
            m.humidity({reporting: {min: 5, max: 3600, change: 100}}),
            m.bindCluster({cluster: "genPollCtrl", clusterType: "input"}),
            m.enumLookup<"customSonoffSnzb02wd", SonoffSnzb02wd>({
                name: "temperature_units",
                lookup: {celsius: 0, fahrenheit: 1},
                cluster: "customSonoffSnzb02wd",
                attribute: "temperatureUnits",
                entityCategory: "config",
                description:
                    "The unit of the temperature displayed on the device screen. Note: wake up the device by pressing the button on the back before changing this value.",
            }),
            m.numeric<"customSonoffSnzb02wd", SonoffSnzb02wd>({
                name: "temperature_calibration",
                cluster: "customSonoffSnzb02wd",
                attribute: "temperatureCalibration",
                entityCategory: "config",
                description: "Offset to add/subtract to the reported temperature",
                valueMin: -50,
                valueMax: 50,
                scale: 100,
                valueStep: 0.1,
                unit: "°C",
            }),
            m.numeric<"customSonoffSnzb02wd", SonoffSnzb02wd>({
                name: "humidity_calibration",
                cluster: "customSonoffSnzb02wd",
                attribute: "humidityCalibration",
                entityCategory: "config",
                description: "Offset to add/subtract to the reported relative humidity",
                valueMin: -50,
                valueMax: 50,
                scale: 100,
                valueStep: 0.1,
                unit: "%",
            }),
        ],
    },
    {
        zigbeeModel: ["SNZB-02DR2"],
        model: "SNZB-02DR2",
        vendor: "SONOFF",
        description: "Temperature and humidity sensor with display and relay control",
        extend: [
            m.deviceAddCustomCluster("customSonoffSnzb02dr2", {
                name: "customSonoffSnzb02dr2",
                ID: 0xfc11,
                attributes: {
                    comfortTemperatureMax: {name: "comfortTemperatureMax", ID: 0x0003, type: Zcl.DataType.INT16, write: true, min: -32768},
                    comfortTemperatureMin: {name: "comfortTemperatureMin", ID: 0x0004, type: Zcl.DataType.INT16, write: true, min: -32768},
                    comfortHumidityMin: {name: "comfortHumidityMin", ID: 0x0005, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    comfortHumidityMax: {name: "comfortHumidityMax", ID: 0x0006, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    temperatureUnits: {name: "temperatureUnits", ID: 0x0007, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    temperatureCalibration: {name: "temperatureCalibration", ID: 0x2003, type: Zcl.DataType.INT16, write: true, min: -32768},
                    humidityCalibration: {name: "humidityCalibration", ID: 0x2004, type: Zcl.DataType.INT16, write: true, min: -32768},
                    temperatureSensorSelect: {name: "temperatureSensorSelect", ID: 0x600e, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    externalTemperature: {name: "externalTemperature", ID: 0x600d, type: Zcl.DataType.INT16, write: true, min: -32768},
                    externalHumidity: {name: "externalHumidity", ID: 0x6018, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    remoteSourceItems: {name: "remoteSourceItems", ID: 0x601e, type: Zcl.DataType.ARRAY, write: true},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.battery({voltage: true, voltageReporting: true}),
            m.temperature(),
            m.humidity(),
            m.bindCluster({cluster: "genPollCtrl", clusterType: "input"}),
            withConditionalExpose(
                m.enumLookup<"customSonoffSnzb02dr2", SonoffSnzb02dr2>({
                    name: "temperature_sensor_select",
                    lookup: {internal: 0, external: 1},
                    cluster: "customSonoffSnzb02dr2",
                    attribute: "temperatureSensorSelect",
                    entityCategory: "config",
                    description:
                        "Data source shown on the display. Set to 'external' to enable the external display and show the values written to external_temperature and external_humidity; set to 'internal' to show the built-in sensor again.",
                    fzConvert: (model, msg, publish, options, meta) => {
                        if (msg.data.temperatureSensorSelect === 0) return {temperature_sensor_select: "internal"};
                        if (msg.data.temperatureSensorSelect === 1) return {temperature_sensor_select: "external"};
                    },
                }),
                featureGates.snzb02dr2_legacy_remote_source,
                {exposeOnDummy: false},
            ),
            withConditionalExpose(
                m.numeric<"customSonoffSnzb02dr2", SonoffSnzb02dr2>({
                    name: "external_temperature",
                    cluster: "customSonoffSnzb02dr2",
                    attribute: "externalTemperature",
                    description:
                        "Temperature value to display when temperature_sensor_select is set to 'external'. Push readings here from another sensor (e.g. via an automation).",
                    access: "STATE_SET",
                    valueMin: -50,
                    valueMax: 125,
                    scale: 100,
                    valueStep: 0.1,
                    unit: "°C",
                }),
                featureGates.snzb02dr2_legacy_remote_source,
                {exposeOnDummy: false},
            ),
            withConditionalExpose(
                m.numeric<"customSonoffSnzb02dr2", SonoffSnzb02dr2>({
                    name: "external_humidity",
                    cluster: "customSonoffSnzb02dr2",
                    attribute: "externalHumidity",
                    description:
                        "Relative humidity value to display when temperature_sensor_select is set to 'external'. Push readings here from another sensor. Requires device firmware 1.0.4 or later.",
                    access: "STATE_SET",
                    valueMin: 0,
                    valueMax: 100,
                    scale: 100,
                    valueStep: 0.1,
                    unit: "%",
                }),
                featureGates.snzb02dr2_legacy_remote_source,
                {exposeOnDummy: false},
            ),
            withConditionalExpose(sonoffExtend.snzb02dr2RemoteSource(), featureGates.snzb02dr2_support_remote_source),
            m.numeric<"customSonoffSnzb02dr2", SonoffSnzb02dr2>({
                name: "comfort_temperature_min",
                homeassistant: {name: "Comfort temperature min"},
                cluster: "customSonoffSnzb02dr2",
                attribute: "comfortTemperatureMin",
                entityCategory: "config",
                description:
                    "Minimum temperature that is considered comfortable. The device will display ❄️ when the temperature is lower than this value. Note: wake up the device by pressing the button on the back before changing this value.",
                valueMin: -10,
                valueMax: 60,
                scale: 100,
                valueStep: 0.1,
                unit: "°C",
            }),
            m.numeric<"customSonoffSnzb02dr2", SonoffSnzb02dr2>({
                name: "comfort_temperature_max",
                homeassistant: {name: "Comfort temperature max"},
                cluster: "customSonoffSnzb02dr2",
                attribute: "comfortTemperatureMax",
                entityCategory: "config",
                description:
                    "Maximum temperature that is considered comfortable. The device will display 🔥 when the temperature is higher than this value. Note: wake up the device by pressing the button on the back before changing this value.",
                valueMin: -10,
                valueMax: 60,
                scale: 100,
                valueStep: 0.1,
                unit: "°C",
            }),
            m.numeric<"customSonoffSnzb02dr2", SonoffSnzb02dr2>({
                name: "comfort_humidity_min",
                cluster: "customSonoffSnzb02dr2",
                attribute: "comfortHumidityMin",
                entityCategory: "config",
                description:
                    "Minimum relative humidity that is considered comfortable. The device will display ☀️ when the humidity is lower than this value. Note: wake up the device by pressing the button on the back before changing this value.",
                valueMin: 5,
                valueMax: 95,
                scale: 100,
                valueStep: 0.1,
                unit: "%",
            }),
            m.numeric<"customSonoffSnzb02dr2", SonoffSnzb02dr2>({
                name: "comfort_humidity_max",
                cluster: "customSonoffSnzb02dr2",
                attribute: "comfortHumidityMax",
                entityCategory: "config",
                description:
                    "Maximum relative humidity that is considered comfortable. The device will display 💧 when the humidity is higher than this value. Note: wake up the device by pressing the button on the back before changing this value.",
                valueMin: 5,
                valueMax: 95,
                scale: 100,
                valueStep: 0.1,
                unit: "%",
            }),
            m.enumLookup<"customSonoffSnzb02dr2", SonoffSnzb02dr2>({
                name: "temperature_units",
                lookup: {celsius: 0, fahrenheit: 1},
                cluster: "customSonoffSnzb02dr2",
                attribute: "temperatureUnits",
                entityCategory: "config",
                description:
                    "The unit of the temperature displayed on the device screen. Note: wake up the device by pressing the button on the back before changing this value.",
            }),
            m.numeric<"customSonoffSnzb02dr2", SonoffSnzb02dr2>({
                name: "temperature_calibration",
                cluster: "customSonoffSnzb02dr2",
                attribute: "temperatureCalibration",
                entityCategory: "config",
                description: "Offset to add/subtract to the reported temperature",
                valueMin: -50,
                valueMax: 50,
                scale: 100,
                valueStep: 0.1,
                unit: "°C",
            }),
            m.numeric<"customSonoffSnzb02dr2", SonoffSnzb02dr2>({
                name: "humidity_calibration",
                cluster: "customSonoffSnzb02dr2",
                attribute: "humidityCalibration",
                entityCategory: "config",
                description: "Offset to add/subtract to the reported relative humidity",
                valueMin: -50,
                valueMax: 50,
                scale: 100,
                valueStep: 0.1,
                unit: "%",
            }),
        ],
        ota: true,
    },
    {
        fingerprint: [
            {
                type: "EndDevice",
                manufacturerName: "eWeLink",
                modelID: "66666",
                endpoints: [{ID: 1, profileID: 260, deviceID: 1026, inputClusters: [0, 3, 1280, 1], outputClusters: [3]}],
            },
            {
                // SNZB-O3 OUVOPO Wireless Motion Sensor (2023)
                type: "EndDevice",
                manufacturerName: "eWeLink",
                modelID: "SNZB-03",
                endpoints: [{ID: 1, profileID: 260, deviceID: 1026, inputClusters: [0, 3, 1280, 1], outputClusters: [3]}],
            },
            {
                type: "EndDevice",
                manufacturerName: "eWeLink",
                modelID: "SNZB-03",
                endpoints: [{ID: 1, profileID: 260, deviceID: 1026, inputClusters: [0, 3, 1, 1280, 32], outputClusters: [25]}],
            },
        ],
        zigbeeModel: ["MS01", "MSO1", "SNZB-03", "CK-TLSR8656-SS5-01(7002)"],
        model: "SNZB-03",
        vendor: "SONOFF",
        whiteLabel: [
            {vendor: "eWeLink", model: "RHK09"},
            {vendor: "eWeLink", model: "SQ510A"},
            {
                vendor: "eWeLink",
                model: "SNZB-03_eWeLink",
                fingerprint: [
                    {
                        // SNZB-O3 OUVOPO Wireless Motion Sensor (2023)
                        type: "EndDevice",
                        manufacturerName: "eWeLink",
                        modelID: "SNZB-03",
                        endpoints: [{ID: 1, profileID: 260, deviceID: 1026, inputClusters: [0, 3, 1280, 1], outputClusters: [3]}],
                    },
                    {
                        type: "EndDevice",
                        manufacturerName: "eWeLink",
                        modelID: "SNZB-03",
                        endpoints: [{ID: 1, profileID: 260, deviceID: 1026, inputClusters: [0, 3, 1, 1280, 32], outputClusters: [25]}],
                    },
                ],
            },
            {
                vendor: "eWeLink",
                model: "CK-TLSR8656-SS5-01(7002)",
                fingerprint: [
                    {
                        type: "EndDevice",
                        manufacturerName: "eWeLink",
                        modelID: "CK-TLSR8656-SS5-01(7002)",
                    },
                ],
            },
        ],
        description: "Motion sensor",
        extend: [
            ewelinkBattery(),
            m.iasZoneAlarm({zoneType: "occupancy", zoneAttributes: ["alarm_1", "battery_low"]}),
            {
                configure: [
                    async (device) => {
                        // Some eWeLink SNZB-05 (water leak sensors) report modelID SNZB-03,
                        // they can only be told apart by their IAS zoneType.
                        const {zoneType} = await device.getEndpoint(1).read("ssIasZone", ["zoneType"]);

                        if (zoneType === 0x002a) {
                            device.modelID = "SNZB-05";
                            device.save();
                        }
                    },
                ],
                isModernExtend: true,
            },
        ],
    },
    {
        zigbeeModel: ["S26R2ZB"],
        model: "S26R2ZB",
        vendor: "SONOFF",
        description: "Zigbee smart plug",
        extend: [m.onOff({powerOnBehavior: false})],
    },
    {
        zigbeeModel: ["S40LITE"],
        model: "S40ZBTPB",
        vendor: "SONOFF",
        description: "15A Zigbee smart plug",
        extend: [m.onOff({powerOnBehavior: false, skipDuplicateTransaction: true})],
        ota: true,
    },
    {
        zigbeeModel: ["DONGLE-E_R"],
        model: "ZBDongle-E",
        vendor: "SONOFF",
        description: "Sonoff Zigbee 3.0 USB Dongle Plus (EFR32MG21) with router firmware",
        fromZigbee: [fz.linkquality_from_basic, fzLocal.router_config],
        toZigbee: [],
        exposes: [e.numeric("light_indicator_level", ea.STATE).withDescription("Brightness of the indicator light").withAccess(ea.STATE)],
        extend: [m.forcePowerSource({powerSource: "Mains (single phase)"})],
    },
    {
        zigbeeModel: ["Dongle-M_ZBRouter"],
        model: "Dongle-M",
        vendor: "SONOFF",
        description: "Dongle Max MG24 (EFR32MG24) with router firmware",
        fromZigbee: [fz.linkquality_from_basic],
        toZigbee: [],
        extend: [m.forcePowerSource({powerSource: "Mains (single phase)"})],
    },
    {
        zigbeeModel: ["Dongle-LMG21_ZBRouter"],
        model: "Dongle-LMG21",
        vendor: "SONOFF",
        description: "Dongle Lite Zigbee MG21 (EFR32MG21) with router firmware",
        fromZigbee: [fz.linkquality_from_basic],
        toZigbee: [],
        extend: [m.forcePowerSource({powerSource: "Mains (single phase)"})],
    },
    {
        zigbeeModel: ["Dongle-PP10"],
        model: "Dongle-PP10",
        vendor: "SONOFF",
        description: "Dongle Plus CC2674P10 (CC2674P10) with router firmware",
        fromZigbee: [fz.linkquality_from_basic],
        toZigbee: [],
        extend: [m.forcePowerSource({powerSource: "Mains (single phase)"})],
    },
    {
        zigbeeModel: ["Dongle-MP10_ZBRouter"],
        model: "Dongle-MP10",
        vendor: "SONOFF",
        description: "Dongle Max CC2674P10 (CC2674P10) with router firmware",
        fromZigbee: [fz.linkquality_from_basic],
        toZigbee: [],
        extend: [m.forcePowerSource({powerSource: "Mains (single phase)"})],
    },
    {
        zigbeeModel: ["ZBCurtain"],
        model: "ZBCurtain",
        vendor: "SONOFF",
        description: "Zigbee smart curtain motor",
        version: "0.0.1",
        fromZigbee: [fz.cover_position_tilt, fz.battery],
        toZigbee: [tz.cover_state, tz.cover_position_tilt],
        exposes: [e.cover_position(), e.battery()],
        extend: [m.forcePowerSource({powerSource: "Battery"})],
    },
    {
        zigbeeModel: ["SA-029-1", "SA-028-1"],
        model: "SA-028/SA-029",
        vendor: "SONOFF",
        whiteLabel: [{vendor: "Woolley", model: "SA-029-1"}],
        description: "Smart Plug",
        extend: [m.onOff(), m.forcePowerSource({powerSource: "Mains (single phase)"})],
    },
    {
        zigbeeModel: ["Z111PL0H-1JX"],
        model: "Z111PL0H-1JX",
        vendor: "SONOFF",
        whiteLabel: [{vendor: "Woolley", model: "SA-028-1"}],
        description: "Smart Plug",
        extend: [m.onOff({powerOnBehavior: false}), m.forcePowerSource({powerSource: "Mains (single phase)"})],
    },
    {
        zigbeeModel: ["SNZB-01P"],
        model: "SNZB-01P",
        vendor: "SONOFF",
        description: "Wireless button",
        version: "0.0.1",
        extend: [
            ewelinkAction(),
            m.battery({
                percentageReportingConfig: {min: 3600, max: 7200, change: 0},
                voltage: true,
                voltageReporting: true,
                voltageReportingConfig: {min: 3600, max: 7200, change: 0},
            }),
            m.forcePowerSource({powerSource: "Battery"}),
        ],
        ota: true,
    },
    {
        zigbeeModel: ["SNZB-01M"],
        model: "SNZB-01M",
        vendor: "SONOFF",
        description: "Four-way wireless button",
        fromZigbee: [fzLocal.key_action_event],
        exposes: [
            e.action([
                "single_button_1",
                "double_button_1",
                "long_button_1",
                "triple_button_1",
                "single_button_2",
                "double_button_2",
                "long_button_2",
                "triple_button_2",
                "single_button_3",
                "double_button_3",
                "long_button_3",
                "triple_button_3",
                "single_button_4",
                "double_button_4",
                "long_button_4",
                "triple_button_4",
            ]),
        ],
        extend: [
            m.battery({percentage: true, percentageReporting: true}),
            m.deviceAddCustomCluster("customSonoffSnzb01m", {
                name: "customSonoffSnzb01m",
                ID: 0xfc12,
                attributes: {
                    keyActionEvent: {name: "keyActionEvent", ID: 0x0000, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                },
                commands: {},
                commandsResponse: {},
            }),
        ],
        ota: true,
    },
    {
        zigbeeModel: ["SNZB-02P"],
        model: "SNZB-02P",
        vendor: "SONOFF",
        description: "Temperature and humidity sensor",
        ota: true,
        extend: [
            m.deviceAddCustomCluster("customSonoffSnzb02p", {
                name: "customSonoffSnzb02p",
                ID: 0xfc11,
                attributes: {
                    temperatureCalibration: {name: "temperatureCalibration", ID: 0x2003, type: Zcl.DataType.INT16, write: true, min: -32768},
                    humidityCalibration: {name: "humidityCalibration", ID: 0x2004, type: Zcl.DataType.INT16, write: true, min: -32768},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.battery({percentage: true}),
            m.temperature(),
            m.humidity(),
            m.bindCluster({cluster: "genPollCtrl", clusterType: "input"}),
            m.numeric<"customSonoffSnzb02p", SonoffSnzb02p>({
                name: "temperature_calibration",
                cluster: "customSonoffSnzb02p",
                attribute: "temperatureCalibration",
                entityCategory: "config",
                description: "Offset to add/subtract to the reported temperature",
                valueMin: -50,
                valueMax: 50,
                scale: 100,
                valueStep: 0.1,
                unit: "°C",
            }),
            m.numeric<"customSonoffSnzb02p", SonoffSnzb02p>({
                name: "humidity_calibration",
                cluster: "customSonoffSnzb02p",
                attribute: "humidityCalibration",
                entityCategory: "config",
                description: "Offset to add/subtract to the reported relative humidity",
                valueMin: -50,
                valueMax: 50,
                scale: 100,
                valueStep: 0.1,
                unit: "%",
            }),
        ],
    },
    {
        zigbeeModel: ["SNZB-04P"],
        model: "SNZB-04P",
        vendor: "SONOFF",
        description: "Contact sensor",
        extend: [
            m.iasZoneAlarm({zoneType: "contact", zoneAttributes: ["alarm_1", "battery_low"]}),
            m.binary({
                name: "tamper",
                cluster: 0xfc11,
                attribute: {ID: 0x2000, type: 0x20},
                description: "Tamper-proof status",
                valueOn: [true, 0x01],
                valueOff: [false, 0x00],
                zigbeeCommandOptions: {manufacturerCode: Zcl.ManufacturerCode.SHENZHEN_COOLKIT_TECHNOLOGY_CO_LTD},
                access: "STATE_GET",
            }),
            ewelinkBattery(),
        ],
        ota: true,
    },
    {
        zigbeeModel: ["SNZB-04PR2"],
        model: "SNZB-04PR2",
        vendor: "SONOFF",
        description: "Contact sensor",
        version: "0.0.1",
        extend: [
            m.iasZoneAlarm({zoneType: "contact", zoneAttributes: ["alarm_1", "battery_low"]}),
            m.binary({
                name: "tamper",
                cluster: 0xfc11,
                attribute: {ID: 0x2000, type: 0x20},
                description: "Tamper-proof status",
                valueOn: [true, 0x01],
                valueOff: [false, 0x00],
                zigbeeCommandOptions: {manufacturerCode: Zcl.ManufacturerCode.SHENZHEN_COOLKIT_TECHNOLOGY_CO_LTD},
                access: "STATE_GET",
            }),
            m.battery({
                percentageReportingConfig: {min: 3600, max: 7200, change: 2},
                voltage: true,
                voltageReporting: true,
                voltageReportingConfig: false,
            }),
        ],
        ota: true,
    },
    {
        zigbeeModel: ["SNZB-03P"],
        model: "SNZB-03P",
        vendor: "SONOFF",
        description: "Zigbee PIR sensor",
        extend: [
            m.occupancy(),
            m.numeric({
                name: "motion_timeout",
                cluster: "msOccupancySensing",
                attribute: "ultrasonicOToUDelay",
                description: "Occupied to unoccupied delay",
                valueMin: 5,
                valueMax: 60,
            }),
            m.enumLookup({
                name: "illumination",
                lookup: {dim: 0, bright: 1},
                cluster: 0xfc11,
                attribute: {ID: 0x2001, type: 0x20},
                zigbeeCommandOptions: {manufacturerCode: Zcl.ManufacturerCode.SHENZHEN_COOLKIT_TECHNOLOGY_CO_LTD},
                description: "Only updated when occupancy is detected",
                access: "STATE",
            }),
            ewelinkBattery(),
        ],
        ota: true,
    },
    {
        zigbeeModel: ["SNZB-05P"],
        model: "SNZB-05P",
        vendor: "SONOFF",
        ota: true,
        description: "Zigbee water sensor",
        version: "0.0.1",
        extend: [
            m.battery(),
            m.iasZoneAlarm({zoneType: "water_leak", zoneAttributes: ["alarm_1", "battery_low"]}),
            m.forcePowerSource({powerSource: "Battery"}),
        ],
    },
    {
        zigbeeModel: ["SNZB-06P"],
        model: "SNZB-06P",
        vendor: "SONOFF",
        description: "Zigbee occupancy sensor",
        extend: [
            m.occupancy({reporting: false}),
            m.numeric({
                name: "occupancy_timeout",
                cluster: "msOccupancySensing",
                attribute: "ultrasonicOToUDelay",
                description: "Occupied to unoccupied delay",
                valueMin: 15,
                valueMax: 65535,
            }),
            m.enumLookup({
                name: "occupancy_sensitivity",
                lookup: {low: 1, medium: 2, high: 3},
                cluster: "msOccupancySensing",
                attribute: "ultrasonicUToOThreshold",
                description: "Sensitivity of human presence detection",
            }),
            m.enumLookup({
                name: "illumination",
                lookup: {dim: 0, bright: 1},
                cluster: 0xfc11,
                attribute: {ID: 0x2001, type: 0x20},
                description: "Only updated when occupancy is detected",
                zigbeeCommandOptions: {manufacturerCode: Zcl.ManufacturerCode.SHENZHEN_COOLKIT_TECHNOLOGY_CO_LTD},
                access: "STATE",
            }),
        ],
        ota: true,
    },
    {
        zigbeeModel: ["MG1_5RZ"],
        model: "MG1_5RZ",
        vendor: "SONOFF",
        description: "Zigbee human presence radar (5.8 GHz)",
        extend: [
            m.occupancy({reporting: false}),
            m.numeric({
                name: "occupied_to_unoccupied_delay",
                cluster: "msOccupancySensing",
                attribute: "ultrasonicOToUDelay",
                description: "Ultrasonic occupied → unoccupied delay (seconds)",
                valueMin: 60,
                valueMax: 65535,
            }),
            m.numeric({
                name: "unoccupied_to_occupied_delay",
                cluster: "msOccupancySensing",
                attribute: "ultrasonicUToODelay",
                description: "Ultrasonic unoccupied → occupied delay (seconds)",
                valueMin: 0,
                valueMax: 65535,
            }),
            m.enumLookup({
                name: "occupancy_sensitivity",
                lookup: {low: 1, medium: 2, high: 3},
                cluster: "msOccupancySensing",
                attribute: "ultrasonicUToOThreshold",
                description: "Sensitivity of human presence detection",
            }),
        ],
        ota: false,
    },
    {
        zigbeeModel: ["TRVZB"],
        model: "TRVZB",
        vendor: "SONOFF",
        description: "Zigbee thermostatic radiator valve",
        exposes: [
            e
                .climate()
                .withSetpoint("occupied_heating_setpoint", 4, 35, 0.5)
                .withLocalTemperature()
                .withLocalTemperatureCalibration(-12.7, 12.7, 0.2)
                .withSystemMode(["off", "auto", "heat"], ea.ALL, "Mode of the thermostat")
                .withRunningState(["idle", "heat"], ea.STATE_GET),
            e.battery(),
        ],
        fromZigbee: [fz.thermostat, fz.battery],
        toZigbee: [
            tz.thermostat_local_temperature,
            tz.thermostat_local_temperature_calibration,
            tz.thermostat_occupied_heating_setpoint,
            tz.thermostat_system_mode,
            tz.thermostat_running_state,
        ],
        extend: [
            m.customLocalTemperatureCalibrationRange({min: -12.7, max: 12.7}),
            m.deviceAddCustomCluster("customSonoffTrvzb", {
                name: "customSonoffTrvzb",
                ID: 0xfc11,
                attributes: {
                    childLock: {name: "childLock", ID: 0x0000, type: Zcl.DataType.BOOLEAN, write: true},
                    tamper: {name: "tamper", ID: 0x2000, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    illumination: {name: "illumination", ID: 0x2001, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    openWindow: {name: "openWindow", ID: 0x6000, type: Zcl.DataType.BOOLEAN, write: true},
                    frostProtectionTemperature: {name: "frostProtectionTemperature", ID: 0x6002, type: Zcl.DataType.INT16, write: true, min: -32768},
                    idleSteps: {name: "idleSteps", ID: 0x6003, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    closingSteps: {name: "closingSteps", ID: 0x6004, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    valveOpeningLimitVoltage: {name: "valveOpeningLimitVoltage", ID: 0x6005, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    valveClosingLimitVoltage: {name: "valveClosingLimitVoltage", ID: 0x6006, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    valveMotorRunningVoltage: {name: "valveMotorRunningVoltage", ID: 0x6007, type: Zcl.DataType.UINT16, write: true, max: 0xffff},
                    valveOpeningDegree: {name: "valveOpeningDegree", ID: 0x600b, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    valveClosingDegree: {name: "valveClosingDegree", ID: 0x600c, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    tempAccuracy: {name: "tempAccuracy", ID: 0x6011, type: Zcl.DataType.INT16, write: true, min: -32768},
                    temporaryMode: {name: "temporaryMode", ID: 0x6014, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    temporaryModeTime: {name: "temporaryModeTime", ID: 0x6015, type: Zcl.DataType.UINT32, write: true, max: 0xffffffff},
                    temporaryModeTemp: {name: "temporaryModeTemp", ID: 0x6016, type: Zcl.DataType.INT16, write: true, min: -32768},
                    externalTemperatureInput: {
                        name: "externalTemperatureInput",
                        ID: 0x600d,
                        type: Zcl.DataType.INT16,

                        write: true,
                        min: -32768,
                    },
                    temperatureSensorSelect: {
                        name: "temperatureSensorSelect",
                        ID: 0x600e,
                        type: Zcl.DataType.UINT8,

                        write: true,
                        max: 0xff,
                    },
                    smartTempControl: {name: "smartTempControl", ID: 0x6017, type: Zcl.DataType.BITMAP8, write: true},
                    screenDirection: {name: "screenDirection", ID: 0x0021, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.numeric<"customSonoffTrvzb", SonoffTrvzb>({
                name: "timer_mode_target_temp",
                cluster: "customSonoffTrvzb",
                attribute: "temporaryModeTemp",
                entityCategory: "config",
                description: "In timer mode, the temperature can be set to 4-35 ℃.",
                valueMin: 4.0,
                valueMax: 35.0,
                valueStep: 0.5,
                unit: "°C",
                scale: 100,
                fzConvert: trvzbTimerModeTempFzConvert,
            }),
            m.numeric<"customSonoffTrvzb", SonoffTrvzb>({
                name: "temporary_mode_duration",
                cluster: "customSonoffTrvzb",
                attribute: "temporaryModeTime",
                entityCategory: "config",
                description:
                    "Boost Mode: Sets maximum TRV temperature for up to 180 minutes." +
                    "Timer Mode: Customizes temperature and duration, up to 24 hours.",
                valueMin: 0,
                valueMax: 1440,
                valueStep: 1,
                unit: "minutes",
                scale: 60,
            }),
            m.enumLookup<"customSonoffTrvzb", SonoffTrvzb>({
                name: "temporary_mode_select",
                label: "Temporary mode ",
                lookup: {boost: 0, timer: 1},
                cluster: "customSonoffTrvzb",
                attribute: "temporaryMode",
                entityCategory: "config",
                description:
                    "Boost mode: Activates maximum TRV temperature for a user-defined duration, enabling rapid heating. " +
                    "Timer Mode: Allows customization of temperature and duration for precise heating control." +
                    "After the set duration, the system will return to its previous normal mode and temperature.",
            }),
            m.binary<"customSonoffTrvzb", SonoffTrvzb>({
                name: "child_lock",
                cluster: "customSonoffTrvzb",
                attribute: "childLock",
                entityCategory: "config",
                description: "Enables/disables physical input on the device",
                valueOn: ["LOCK", 0x01],
                valueOff: ["UNLOCK", 0x00],
            }),
            m.binary<"customSonoffTrvzb", SonoffTrvzb>({
                name: "open_window",
                cluster: "customSonoffTrvzb",
                attribute: "openWindow",
                entityCategory: "config",
                description: "Automatically turns off the radiator when local temperature drops by more than 1.5°C in 4.5 minutes.",
                valueOn: ["ON", 0x01],
                valueOff: ["OFF", 0x00],
            }),
            m.numeric<"customSonoffTrvzb", SonoffTrvzb>({
                name: "frost_protection_temperature",
                cluster: "customSonoffTrvzb",
                attribute: "frostProtectionTemperature",
                entityCategory: "config",
                description: "Minimum temperature at which to automatically turn on the radiator, if system mode is off, to prevent pipes freezing.",
                valueMin: 4.0,
                valueMax: 35.0,
                valueStep: 0.5,
                unit: "°C",
                scale: 100,
            }),
            m.enumLookup<"customSonoffTrvzb", SonoffTrvzb>({
                name: "temperature_sensor_select",
                label: "Temperature sensor",
                lookup: sonoffTemperatureSensorSelectLookup,
                cluster: "customSonoffTrvzb",
                attribute: "temperatureSensorSelect",
                description:
                    "Select the temperature source used for control." +
                    "local_temperature: Uses the built-in sensor." +
                    "remote_temperature: Uses the external temperature sensor." +
                    "remote_source_offline: The external sensor is offline, so the device automatically uses the built-in sensor." +
                    "When the external sensor reconnects, the device reports 0x03 and switches back to the external temperature sensor.",
                fzConvert: (model, msg) => {
                    const temperatureSensorSelect = getSonoffTemperatureSensorSelect(msg.data.temperatureSensorSelect);
                    if (temperatureSensorSelect !== undefined) return {temperature_sensor_select: temperatureSensorSelect};
                },
            }),
            m.numeric<"customSonoffTrvzb", SonoffTrvzb>({
                name: "external_temperature_input",
                label: "External temperature",
                cluster: "customSonoffTrvzb",
                attribute: "externalTemperatureInput",
                entityCategory: "config",
                description:
                    "The value of an external temperature sensor. Note: synchronisation of this value with the external temperature sensor needs to happen outside of Zigbee2MQTT.",
                valueMin: 0.0,
                valueMax: 99.9,
                valueStep: 0.1,
                unit: "°C",
                scale: 100,
                precision: 1,
            }),
            m.numeric<"customSonoffTrvzb", SonoffTrvzb>({
                name: "idle_steps",
                cluster: "customSonoffTrvzb",
                attribute: "idleSteps",
                entityCategory: "diagnostic",
                description: "Number of steps used for calibration (no-load steps)",
                access: "STATE_GET",
            }),
            m.numeric<"customSonoffTrvzb", SonoffTrvzb>({
                name: "closing_steps",
                cluster: "customSonoffTrvzb",
                attribute: "closingSteps",
                entityCategory: "diagnostic",
                description: "Number of steps it takes to close the valve",
                access: "STATE_GET",
            }),
            m.numeric<"customSonoffTrvzb", SonoffTrvzb>({
                name: "valve_opening_limit_voltage",
                cluster: "customSonoffTrvzb",
                attribute: "valveOpeningLimitVoltage",
                entityCategory: "diagnostic",
                description: "Valve opening limit voltage",
                unit: "mV",
                access: "STATE_GET",
            }),
            m.numeric<"customSonoffTrvzb", SonoffTrvzb>({
                name: "valve_closing_limit_voltage",
                cluster: "customSonoffTrvzb",
                attribute: "valveClosingLimitVoltage",
                entityCategory: "diagnostic",
                description: "Valve closing limit voltage",
                unit: "mV",
                access: "STATE_GET",
            }),
            m.numeric<"customSonoffTrvzb", SonoffTrvzb>({
                name: "valve_motor_running_voltage",
                cluster: "customSonoffTrvzb",
                attribute: "valveMotorRunningVoltage",
                entityCategory: "diagnostic",
                description: "Valve motor running voltage",
                unit: "mV",
                access: "STATE_GET",
            }),
            m.numeric<"customSonoffTrvzb", SonoffTrvzb>({
                name: "valve_opening_degree",
                cluster: "customSonoffTrvzb",
                attribute: "valveOpeningDegree",
                entityCategory: "config",
                description:
                    "Valve open position (percentage) control. " +
                    "If the opening degree is set to 100%, the valve is fully open when it is opened. " +
                    "If the opening degree is set to 0%, the valve is fully closed when it is opened, " +
                    "and the default value is 100%. " +
                    "Note: only version v1.1.4 or higher is supported.",
                valueMin: 0.0,
                valueMax: 100.0,
                valueStep: 1.0,
                unit: "%",
            }),
            m.numeric<"customSonoffTrvzb", SonoffTrvzb>({
                name: "valve_closing_degree",
                cluster: "customSonoffTrvzb",
                attribute: "valveClosingDegree",
                entityCategory: "config",
                description:
                    "Valve closed position (percentage) control. " +
                    "If the closing degree is set to 100%, the valve is fully closed when it is closed. " +
                    "If the closing degree is set to 0%, the valve is fully opened when it is closed, " +
                    "and the default value is 100%. " +
                    "Note: Only version v1.1.4 or higher is supported.",
                valueMin: 0.0,
                valueMax: 100.0,
                valueStep: 1.0,
                unit: "%",
            }),
            m.numeric<"customSonoffTrvzb", SonoffTrvzb>({
                name: "temperature_accuracy",
                cluster: "customSonoffTrvzb",
                attribute: "tempAccuracy",
                entityCategory: "config",
                description:
                    "Temperature control accuracy. " +
                    "The range is -0.2 ~ -1°C, with an interval of 0.2, and the default is -1. " +
                    "If the temperature control accuracy is selected as -1°C (default value) and the target temperature is 26 degrees, " +
                    "then TRVZB will close the valve when the room temperature reaches 26 degrees and open the valve at 25 degrees. " +
                    "If -0.4°C is chosen as the temperature control accuracy, then the valve will close when the room temperature reaches 26 degrees and open at 25.6 degrees." +
                    "Note: Only version v1.3.0 or higher is supported.",
                valueMin: -1.0,
                valueMax: -0.2,
                valueStep: 0.2,
                unit: "°C",
                scale: 100,
            }),
            sonoffExtend.weeklySchedule(),
            m.customTimeResponse("1970_UTC"),
            m.binary<"customSonoffTrvzb", SonoffTrvzb>({
                name: "smart_temperature_control",
                cluster: "customSonoffTrvzb",
                attribute: "smartTempControl",
                description:
                    "Enable adaptive valve control using a PID algorithm. " +
                    'When enabled, "Valve Opening Percentage" and "Temperature Accuracy" are unavailable.',
                access: "ALL",
                valueOn: [true, 0x02],
                valueOff: [false, 0x00],
            }),
            withConditionalExpose(
                m.enumLookup<"customSonoffTrvzb", SonoffTrvzb>({
                    name: "screen_orientation",
                    label: "Screen orientation",
                    lookup: {standard: 2, flipped: 0},
                    cluster: "customSonoffTrvzb",
                    attribute: "screenDirection",
                    entityCategory: "config",
                    description: "Select the display orientation.",
                }),
                featureGates.trvzb_support_screen_orientation,
            ),
        ],
        ota: true,
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["hvacThermostat"]);
            await reporting.thermostatTemperature(endpoint);
            await reporting.thermostatOccupiedHeatingSetpoint(endpoint);
            await reporting.thermostatSystemMode(endpoint);
            await endpoint.read("hvacThermostat", ["localTemperatureCalibration"]);
            await endpoint.read(0xfc11, [0x0000, 0x6000, 0x6002, 0x6003, 0x6004, 0x6005, 0x6006, 0x6007, 0x600e]);
        },
    },
    {
        zigbeeModel: ["TRV-ZBT"],
        model: "TRV-ZBT",
        vendor: "SONOFF",
        description: "Zigbee thermostatic radiator valve",
        exposes: [
            e
                .climate()
                .withSetpoint(
                    "occupied_heating_setpoint",
                    sonoffTrvzbtTargetTemperatureRange.min,
                    sonoffTrvzbtTargetTemperatureRange.max,
                    sonoffTrvzbtTargetTemperatureRange.step,
                )
                .withLocalTemperature()
                .withLocalTemperatureCalibration(
                    sonoffTrvzbtLocalTemperatureCalibrationRange.min,
                    sonoffTrvzbtLocalTemperatureCalibrationRange.max,
                    sonoffTrvzbtLocalTemperatureCalibrationRange.step,
                )
                .withSystemMode(["off", "auto", "heat"], ea.ALL, "Mode of the thermostat")
                .withRunningState(["idle", "heat"], ea.STATE_GET),
        ],
        fromZigbee: [fz.thermostat],
        toZigbee: [
            tz.thermostat_local_temperature,
            tz.thermostat_local_temperature_calibration,
            tz.thermostat_occupied_heating_setpoint,
            tz.thermostat_system_mode,
            tz.thermostat_running_state,
        ],
        version: "0.0.1",
        extend: [
            m.battery({voltage: true, voltageReporting: true}),
            m.customLocalTemperatureCalibrationRange({
                min: sonoffTrvzbtLocalTemperatureCalibrationRange.min,
                max: sonoffTrvzbtLocalTemperatureCalibrationRange.max,
            }),
            m.deviceAddCustomCluster("customSonoffTrvzbt", {
                name: "customSonoffTrvzbt",
                ID: 0xfc11,
                attributes: {
                    childLock: {name: "childLock", ID: 0x0000, type: Zcl.DataType.BOOLEAN, write: true},
                    faultCode: {name: "faultCode", ID: 0x0010, type: Zcl.DataType.UINT32, max: 0xffffffff},
                    screenDirection: {name: "screenDirection", ID: 0x0021, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    openWindow: {name: "openWindow", ID: 0x6000, type: Zcl.DataType.BOOLEAN, write: true},
                    frostProtectionTemperature: {name: "frostProtectionTemperature", ID: 0x6002, type: Zcl.DataType.INT16, write: true, min: -32768},
                    idleSteps: {name: "idleSteps", ID: 0x6003, type: Zcl.DataType.UINT16, max: 0xffff},
                    closingSteps: {name: "closingSteps", ID: 0x6004, type: Zcl.DataType.UINT16, max: 0xffff},
                    valveOpeningLimitVoltage: {name: "valveOpeningLimitVoltage", ID: 0x6005, type: Zcl.DataType.UINT16, max: 0xffff},
                    valveClosingLimitVoltage: {name: "valveClosingLimitVoltage", ID: 0x6006, type: Zcl.DataType.UINT16, max: 0xffff},
                    valveMotorRunningVoltage: {name: "valveMotorRunningVoltage", ID: 0x6007, type: Zcl.DataType.UINT16, max: 0xffff},
                    valveOpeningDegree: {name: "valveOpeningDegree", ID: 0x600b, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    valveClosingDegree: {name: "valveClosingDegree", ID: 0x600c, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    externalTemperatureInput: {name: "externalTemperatureInput", ID: 0x600d, type: Zcl.DataType.INT16, write: true, min: -32768},
                    temperatureSensorSelect: {name: "temperatureSensorSelect", ID: 0x600e, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    temperatureTriggerOfValveOpening: {
                        name: "temperatureTriggerOfValveOpening",
                        ID: 0x6011,
                        type: Zcl.DataType.INT16,
                        write: true,
                        min: -32768,
                    },
                    temperatureControlMode: {name: "temperatureControlMode", ID: 0x6013, type: Zcl.DataType.ENUM8, write: true, max: 0xff},
                    temporaryMode: {name: "temporaryMode", ID: 0x6014, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    temporaryModeTime: {name: "temporaryModeTime", ID: 0x6015, type: Zcl.DataType.UINT32, write: true, max: 0xffffffff},
                    temporaryModeTemp: {name: "temporaryModeTemp", ID: 0x6016, type: Zcl.DataType.INT16, write: true, min: -32768},
                    lowBatteryValveState: {name: "lowBatteryValveState", ID: 0x601c, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    weeklyScheduleActiveNum: {name: "weeklyScheduleActiveNum", ID: 0x601d, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    remoteAttributeLinkage: {name: "remoteAttributeLinkage", ID: 0x601e, type: Zcl.DataType.ARRAY, write: true},
                    hvacMessageNotification: {name: "hvacMessageNotification", ID: 0x6030, type: Zcl.DataType.ARRAY},
                    heatPercentageHour: {name: "heatPercentageHour", ID: 0x6033, type: Zcl.DataType.UINT8, max: 0xff},
                    motorTravelCalibration: {name: "motorTravelCalibration", ID: 0x6036, type: Zcl.DataType.BOOLEAN, write: true},
                    motorTravelCalibrationStatus: {name: "motorTravelCalibrationStatus", ID: 0x6037, type: Zcl.DataType.UINT8, max: 0xff},
                    valveOpeningRatio: {name: "valveOpeningRatio", ID: 0x6040, type: Zcl.DataType.UINT8},
                },
                commands: {
                    readTemperatureControlHistory: {
                        name: "readTemperatureControlHistory",
                        ID: 0x0e,
                        parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}],
                    },
                    bluetoothPairing: {name: "bluetoothPairing", ID: 0x10, parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}]},
                    scheduleGroup: {name: "scheduleGroup", ID: 0x13, parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}]},
                },
                commandsResponse: {},
            }),
            sonoffExtend.trvzbtFaultCode(),
            m.enumLookup<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "screen_direction",
                lookup: {"0": 0, "90": 1, "180": 2, "270": 3},
                cluster: "customSonoffTrvzbt",
                attribute: "screenDirection",
                entityCategory: "config",
                description: "Screen direction in degrees",
            }),
            m.binary<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "child_lock",
                cluster: "customSonoffTrvzbt",
                attribute: "childLock",
                entityCategory: "config",
                description: "Enables/disables physical input on the device",
                valueOn: ["LOCK", 0x01],
                valueOff: ["UNLOCK", 0x00],
            }),
            m.binary<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "open_window",
                cluster: "customSonoffTrvzbt",
                attribute: "openWindow",
                entityCategory: "config",
                description: "Automatically turns off the radiator when local temperature drops by more than 1.5°C in 5 minutes.",
                valueOn: ["ON", 0x01],
                valueOff: ["OFF", 0x00],
            }),
            m.numeric<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "frost_protection_temperature",
                cluster: "customSonoffTrvzbt",
                attribute: "frostProtectionTemperature",
                entityCategory: "config",
                description: "Minimum temperature at which to automatically turn on the radiator to prevent freezing.",
                valueMin: sonoffTrvzbtFrostProtectionTemperatureRange.min,
                valueMax: sonoffTrvzbtFrostProtectionTemperatureRange.max,
                valueStep: sonoffTrvzbtFrostProtectionTemperatureRange.step,
                unit: "°C",
                scale: 100,
            }),
            m.enumLookup<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "temperature_sensor_select",
                label: "Temperature sensor",
                lookup: sonoffTemperatureSensorSelectLookup,
                cluster: "customSonoffTrvzbt",
                attribute: "temperatureSensorSelect",
                description:
                    "Select the temperature source used for control." +
                    "local_temperature: Uses the built-in sensor." +
                    "remote_temperature: Uses the external temperature sensor." +
                    "remote_source_offline: The external sensor is offline, so the device automatically uses the built-in sensor." +
                    "When the external sensor reconnects, the device reports 0x03 and switches back to the external temperature sensor.",
                fzConvert: (model, msg) => {
                    const temperatureSensorSelect = getSonoffTemperatureSensorSelect(msg.data.temperatureSensorSelect);
                    if (temperatureSensorSelect !== undefined) return {temperature_sensor_select: temperatureSensorSelect};
                },
            }),
            m.numeric<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "external_temperature_input",
                label: "External temperature",
                cluster: "customSonoffTrvzbt",
                attribute: "externalTemperatureInput",
                entityCategory: "config",
                description:
                    "The value of an external temperature sensor. Note: synchronisation of this value with the external temperature sensor needs to happen outside of Zigbee2MQTT.",
                valueMin: 0.0,
                valueMax: 99.9,
                valueStep: 0.1,
                unit: "°C",
                scale: 100,
                precision: 1,
            }),
            m.numeric<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "idle_steps",
                cluster: "customSonoffTrvzbt",
                attribute: "idleSteps",
                entityCategory: "diagnostic",
                description: "Number of steps used for calibration (no-load steps)",
                access: "STATE_GET",
            }),
            m.numeric<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "closing_steps",
                cluster: "customSonoffTrvzbt",
                attribute: "closingSteps",
                entityCategory: "diagnostic",
                description: "Number of steps it takes to close the valve",
                access: "STATE_GET",
            }),
            m.numeric<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "valve_opening_limit_voltage",
                cluster: "customSonoffTrvzbt",
                attribute: "valveOpeningLimitVoltage",
                entityCategory: "diagnostic",
                description: "Valve opening limit voltage",
                unit: "mV",
                access: "STATE_GET",
            }),
            m.numeric<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "valve_closing_limit_voltage",
                cluster: "customSonoffTrvzbt",
                attribute: "valveClosingLimitVoltage",
                entityCategory: "diagnostic",
                description: "Valve closing limit voltage",
                unit: "mV",
                access: "STATE_GET",
            }),
            m.numeric<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "valve_motor_running_voltage",
                cluster: "customSonoffTrvzbt",
                attribute: "valveMotorRunningVoltage",
                entityCategory: "diagnostic",
                description: "Valve motor running voltage",
                unit: "mV",
                access: "STATE_GET",
            }),
            m.numeric<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "heating_valve_position",
                cluster: "customSonoffTrvzbt",
                attribute: "valveOpeningDegree",
                entityCategory: "config",
                description: "Valve opening percentage during heating.",
                valueMin: 0,
                valueMax: 100,
                valueStep: 1,
                unit: "%",
            }),
            m.numeric<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "idle_valve_position",
                cluster: "customSonoffTrvzbt",
                attribute: "valveClosingDegree",
                entityCategory: "config",
                description:
                    "Valve opening percentage when not heating.Recommended: set the heating valve position higher than the idle valve position.",
                valueMin: 0,
                valueMax: 100,
                valueStep: 1,
                unit: "%",
            }),
            m.numeric<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "temperature_accuracy",
                cluster: "customSonoffTrvzbt",
                attribute: "temperatureTriggerOfValveOpening",
                entityCategory: "config",
                description:
                    "Temperature control accuracy. " +
                    "The range is -0.2 ~ -1°C, with an interval of 0.2, and the default is -1. " +
                    "If the temperature control accuracy is selected as -1°C (default value) and the target temperature is 26 degrees, " +
                    "then TRV-ZBT will close the valve when the room temperature reaches 26 degrees and open the valve at 25 degrees. " +
                    "If -0.4°C is chosen as the temperature control accuracy, then the valve will close when the room temperature reaches 26 degrees and open at 25.6 degrees. ",
                valueMin: -1,
                valueMax: -0.2,
                valueStep: 0.2,
                unit: "°C",
                scale: 100,
            }),
            m.binary<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "smart_temperature_control",
                cluster: "customSonoffTrvzbt",
                attribute: "temperatureControlMode",
                entityCategory: "config",
                description:
                    "Enable adaptive valve control using a PID algorithm. " +
                    'When enabled, "Valve Opening Percentage" and "Temperature Accuracy" are unavailable.',
                valueOn: ["ON", 0x02],
                valueOff: ["OFF", 0x01],
            }),
            sonoffExtend.trvzbtTemporaryMode(),
            m.enumLookup<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "low_battery_valve_state",
                lookup: {close: 0, open_30: 30},
                cluster: "customSonoffTrvzbt",
                attribute: "lowBatteryValveState",
                entityCategory: "config",
                description: "Fixed valve opening percentage used when the battery is too low to operate.",
            }),
            sonoffExtend.trvzbtWeeklySchedule(),
            sonoffExtend.trvzbtReadScheduleOnConfigure(),
            sonoffExtend.trvzbtRemoteTemperatureLinkage(),
            sonoffExtend.trvzbtHvacNotification(),
            m.numeric<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "heat_percentage_hour",
                cluster: "customSonoffTrvzbt",
                attribute: "heatPercentageHour",
                entityCategory: "diagnostic",
                description: "Heating percentage over the last hour",
                valueMin: 0,
                valueMax: 100,
                valueStep: 1,
                unit: "%",
                access: "STATE_GET",
            }),
            m.enumLookup<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "valve_travel_calibration",
                lookup: {calibrate: 0x00},
                cluster: "customSonoffTrvzbt",
                attribute: "motorTravelCalibration",
                entityCategory: "config",
                description: "Calibrates the valve travel range to ensure accurate opening and closing control.",
            }),
            withConditionalExpose(sonoffExtend.trvValveOpening(), featureGates.trvzbt_support_valve_opening),
            sonoffExtend.motorTravelCalibrationStatus(),
            sonoffExtend.trvzbtBluetoothPairing(),
            sonoffExtend.trvzbtTemperatureControlHistory(),
        ],
        ota: true,
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["hvacThermostat"]);
            await reporting.thermostatTemperature(endpoint, {change: 50});
            await reporting.thermostatOccupiedHeatingSetpoint(endpoint);
            await reporting.thermostatSystemMode(endpoint);
            try {
                await endpoint.read("hvacThermostat", [
                    "localTemperatureCalibration",
                    "systemMode",
                    "localTemp",
                    "runningState",
                    "occupiedHeatingSetpoint",
                ]);
            } catch (error) {
                logger.error(`TRV-ZBT failed to read hvacThermostat: ${error}`, NS);
            }
            const customAttributes = [
                0x0000, 0x0010, 0x0021, 0x6000, 0x6002, 0x6003, 0x6004, 0x6005, 0x6006, 0x6007, 0x600b, 0x600c, 0x600d, 0x600e, 0x6011, 0x6013,
                0x6014, 0x6015, 0x6016, 0x601c, 0x601d, 0x601e, 0x6033, 0x6037,
            ];
            await readAttributesInBatches(0xfc11, customAttributes, endpoint);
        },
    },
    {
        zigbeeModel: ["TP-WGZBA"],
        model: "TP-WGZBA",
        vendor: "SONOFF",
        description: "Zigbee thermostat panel",
        exposes: [
            e
                .climate()
                .withSetpoint(
                    "occupied_heating_setpoint",
                    sonoffTpWgzbaTargetTemperatureRange.min,
                    sonoffTpWgzbaTargetTemperatureRange.max,
                    sonoffTpWgzbaTargetTemperatureRange.step,
                )
                .withLocalTemperature()
                .withLocalTemperatureCalibration(
                    sonoffTpWgzbaLocalTemperatureCalibrationRange.min,
                    sonoffTpWgzbaLocalTemperatureCalibrationRange.max,
                    sonoffTpWgzbaLocalTemperatureCalibrationRange.step,
                )
                .withSystemMode(["off", "auto", "heat"], ea.ALL, "Mode of the thermostat")
                .withRunningState(["idle", "heat"], ea.STATE_GET),
        ],
        fromZigbee: [fz.thermostat],
        toZigbee: [
            tz.thermostat_local_temperature,
            tz.thermostat_local_temperature_calibration,
            tz.thermostat_occupied_heating_setpoint,
            tz.thermostat_system_mode,
            tz.thermostat_running_state,
        ],
        extend: [
            m.customLocalTemperatureCalibrationRange({
                min: sonoffTpWgzbaLocalTemperatureCalibrationRange.min,
                max: sonoffTpWgzbaLocalTemperatureCalibrationRange.max,
            }),
            m.deviceAddCustomCluster("customSonoffTpWgzba", {
                name: "customSonoffTpWgzba",
                ID: 0xfc11,
                attributes: {
                    childLock: {name: "childLock", ID: 0x0000, type: Zcl.DataType.BOOLEAN, write: true},
                    btPairingBroadcastReq: {name: "btPairingBroadcastReq", ID: 0x0029, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    defaultDisplayPage: {name: "defaultDisplayPage", ID: 0x002a, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    openWindow: {name: "openWindow", ID: 0x6000, type: Zcl.DataType.BOOLEAN, write: true},
                    frostProtectionTemperature: {name: "frostProtectionTemperature", ID: 0x6002, type: Zcl.DataType.INT16, write: true, min: -32768},
                    temporaryMode: {name: "temporaryMode", ID: 0x6014, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    temporaryModeTime: {name: "temporaryModeTime", ID: 0x6015, type: Zcl.DataType.UINT32, write: true, max: 0xffffffff},
                    temporaryModeTemp: {name: "temporaryModeTemp", ID: 0x6016, type: Zcl.DataType.INT16, write: true, min: -32768},
                    weeklyScheduleActiveNum: {name: "weeklyScheduleActiveNum", ID: 0x601d, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    hvacMessageNotification: {name: "hvacMessageNotification", ID: 0x6030, type: Zcl.DataType.ARRAY},
                    temperatureControlThreshold: {name: "temperatureControlThreshold", ID: 0x601f, type: Zcl.DataType.STRUCT, write: true},
                    radarSensitivityLevel: {name: "radarSensitivityLevel", ID: 0x6020, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    radarDoNotDisturbEnable: {name: "radarDoNotDisturbEnable", ID: 0x6021, type: Zcl.DataType.BOOLEAN, write: true},
                    radarDoNotDisturbPeriod: {name: "radarDoNotDisturbPeriod", ID: 0x6022, type: Zcl.DataType.STRUCT, write: true},
                    screenWorkingBrightness: {name: "screenWorkingBrightness", ID: 0x6023, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    screenStandbyBrightness: {name: "screenStandbyBrightness", ID: 0x6024, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    screenNightStandbyBrightness: {
                        name: "screenNightStandbyBrightness",
                        ID: 0x6025,
                        type: Zcl.DataType.UINT8,
                        write: true,
                        max: 0xff,
                    },
                    screenNightModeEnable: {name: "screenNightModeEnable", ID: 0x6026, type: Zcl.DataType.BOOLEAN, write: true},
                    screenNightModePeriod: {name: "screenNightModePeriod", ID: 0x6027, type: Zcl.DataType.STRUCT, write: true},
                    relayOutputType: {name: "relayOutputType", ID: 0x6028, type: Zcl.DataType.BITMAP8, write: true, max: 0xff},
                    holidayEnable: {name: "holidayEnable", ID: 0x602b, type: Zcl.DataType.BOOLEAN, write: true},
                    holidaySchedule: {name: "holidaySchedule", ID: 0x602c, type: Zcl.DataType.STRUCT, write: true},
                    antiStuckEnable: {name: "antiStuckEnable", ID: 0x602d, type: Zcl.DataType.BOOLEAN, write: true},
                    antiStuckSchedule: {name: "antiStuckSchedule", ID: 0x602e, type: Zcl.DataType.STRUCT, write: true},
                    remoteAttributeLinkage: {name: "remoteAttributeLinkage", ID: 0x601e, type: Zcl.DataType.ARRAY, write: true},
                    currentNtcTemperature: {name: "currentNtcTemperature", ID: 0x6031, type: Zcl.DataType.INT16, min: -32768},
                    overheatProtectionTemperature: {
                        name: "overheatProtectionTemperature",
                        ID: 0x6032,
                        type: Zcl.DataType.INT16,
                        write: true,
                        min: -32768,
                    },
                    overheatProtectionEnable: {name: "overheatProtectionEnable", ID: 0x6034, type: Zcl.DataType.BOOLEAN, write: true},
                    radarEnable: {name: "radarEnable", ID: 0x6035, type: Zcl.DataType.BOOLEAN, write: true},
                },
                commands: {
                    setTemporaryMode: {name: "setTemporaryMode", ID: 0x11, parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}]},
                    readTemperatureControlHistory: {
                        name: "readTemperatureControlHistory",
                        ID: 0x0e,
                        parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}],
                    },
                    scheduleGroup: {name: "scheduleGroup", ID: 0x13, parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}]},
                },
                commandsResponse: {},
            }),
            m.binary<"customSonoffTpWgzba", SonoffTpWgzba>({
                name: "child_lock",
                cluster: "customSonoffTpWgzba",
                attribute: "childLock",
                entityCategory: "config",
                description: "Enables/disables physical input on the device",
                valueOn: ["LOCK", 0x01],
                valueOff: ["UNLOCK", 0x00],
            }),
            m.binary<"customSonoffTpWgzba", SonoffTpWgzba>({
                name: "open_window",
                cluster: "customSonoffTpWgzba",
                attribute: "openWindow",
                entityCategory: "config",
                description: "Automatically stops heating when the room temperature drops by more than 1.5°C within 5 minutes.",
                valueOn: ["ON", 0x01],
                valueOff: ["OFF", 0x00],
            }),
            sonoffExtend.tpWgzbaHvacNotification(),
            m.numeric<"customSonoffTpWgzba", SonoffTpWgzba>({
                name: "frost_protection_temperature",
                cluster: "customSonoffTpWgzba",
                attribute: "frostProtectionTemperature",
                entityCategory: "config",
                description: "The minimum room temperature at which heating automatically turns on in Off mode to prevent pipes from freezing.",
                valueMin: sonoffTpWgzbaFrostProtectionTemperatureRange.min,
                valueMax: sonoffTpWgzbaFrostProtectionTemperatureRange.max,
                valueStep: sonoffTpWgzbaFrostProtectionTemperatureRange.step,
                unit: "°C",
                scale: 100,
            }),
            sonoffExtend.tpWgzbaWeeklySchedule(),
            sonoffExtend.tpWgzbaReadScheduleOnConfigure(),
            sonoffExtend.tpWgzbaTemporaryMode(),
            sonoffExtend.remoteTemperatureSource("customSonoffTpWgzba"),
            sonoffExtend.tpWgzbaTemperatureHysteresis(),
            withConditionalExpose(sonoffExtend.tpWgzbaAntiStuck(), featureGates.tpwgzba_support_iteration),
            withConditionalExpose(
                {
                    ...m.binary<"customSonoffTpWgzba", SonoffTpWgzba>({
                        name: "holiday_enabled",
                        label: "Holiday mode",
                        cluster: "customSonoffTpWgzba",
                        attribute: "holidayEnable",
                        entityCategory: "config",
                        description:
                            "When enabled, the thermostat applies your holiday heating settings at the scheduled start time and resumes normal heating control at the scheduled end time. The thermostat screen displays HO while holiday mode is active.",
                        valueOn: [true, 0x01],
                        valueOff: [false, 0x00],
                    }),
                    configure: [],
                },
                featureGates.tpwgzba_support_iteration,
            ),
            withConditionalExpose(
                sonoffExtend.holidaySchedule({clusterName: "customSonoffTpWgzba", canSelectHeatingBehavior: false}),
                featureGates.tpwgzba_support_iteration,
            ),
            sonoffExtend.tpWgzbaRelayOutput(),
            sonoffExtend.tpWgzbaNtcTemperature(),
            m.binary<"customSonoffTpWgzba", SonoffTpWgzba>({
                name: "ntc_overheat_protection",
                label: "NTC overheat protection",
                cluster: "customSonoffTpWgzba",
                attribute: "overheatProtectionEnable",
                entityCategory: "config",
                description: "Enable or disable NTC overheat protection.",
                valueOn: ["ON", 0x01],
                valueOff: ["OFF", 0x00],
            }),
            m.numeric<"customSonoffTpWgzba", SonoffTpWgzba>({
                name: "ntc_overheat_protection_temperature",
                label: "NTC overheat protection temperature",
                cluster: "customSonoffTpWgzba",
                attribute: "overheatProtectionTemperature",
                entityCategory: "config",
                description: "Temperature threshold at which NTC overheat protection is triggered.",
                valueMin: sonoffTpWgzbaOverheatProtectionTemperatureRange.min,
                valueMax: sonoffTpWgzbaOverheatProtectionTemperatureRange.max,
                valueStep: sonoffTpWgzbaOverheatProtectionTemperatureRange.step,
                unit: "°C",
                scale: sonoffTpWgzbaTemperatureScale,
            }),
            m.binary<"customSonoffTpWgzba", SonoffTpWgzba>({
                name: "radar_detection",
                label: "Radar detection switch",
                cluster: "customSonoffTpWgzba",
                attribute: "radarEnable",
                entityCategory: "config",
                description: "Enable or disable radar presence detection.",
                valueOn: ["enable", 0x01],
                valueOff: ["disable", 0x00],
            }),
            withConditionalExpose(
                {
                    ...m.numeric({
                        name: "occupancy_timeout",
                        label: "Occupancy hold time",
                        cluster: "msOccupancySensing",
                        attribute: "ultrasonicOToUDelay",
                        entityCategory: "config",
                        description:
                            "Set how many seconds the status stays Occupied after the radar stops detecting anyone. If you turn off radar detection while the status is Occupied, it changes to Clear once the hold time expires.",
                        valueMin: 10,
                        valueMax: 3600,
                        unit: "s",
                    }),
                    configure: [],
                },
                featureGates.tpwgzba_support_iteration,
            ),
            m.enumLookup<"customSonoffTpWgzba", SonoffTpWgzba>({
                name: "radar_sensitivity",
                lookup: {low: 0, medium: 1, high: 2},
                cluster: "customSonoffTpWgzba",
                attribute: "radarSensitivityLevel",
                entityCategory: "config",
                description: "Radar detection sensitivity.",
            }),
            m.binary<"customSonoffTpWgzba", SonoffTpWgzba>({
                name: "radar_do_not_disturb",
                cluster: "customSonoffTpWgzba",
                attribute: "radarDoNotDisturbEnable",
                entityCategory: "config",
                description: "Prevent radar detection from waking the screen automatically during the do-not-disturb period.",
                valueOn: ["enable", 0x01],
                valueOff: ["disable", 0x00],
            }),
            sonoffExtend.tpWgzbaTimePeriod(
                "customSonoffTpWgzba",
                "radar_do_not_disturb_period",
                "radarDoNotDisturbPeriod",
                "Period when radar detection does not wake the screen automatically.",
            ),
            withConditionalExpose(
                m.occupancy({
                    reporting: false,
                    description:
                        "Shows Occupied when the thermostat’s radar detects someone within range. Presence detection is paused when radar detection is disabled or Radar Do Not Disturb is active.",
                }),
                featureGates.tpwgzba_support_iteration,
            ),
            withConditionalExpose(
                {
                    ...m.enumLookup<"customSonoffTpWgzba", SonoffTpWgzba>({
                        name: "screen_temperature_display",
                        lookup: {ambient_temperature: 0x00, target_temperature: 0x01},
                        cluster: "customSonoffTpWgzba",
                        attribute: "defaultDisplayPage",
                        entityCategory: "config",
                        description:
                            "Choose whether the screen shows the room temperature or the set temperature. The screen shows the room temperature by default. Press the thermostat button twice to switch between the two.",
                    }),
                    configure: [],
                },
                featureGates.tpwgzba_support_iteration,
            ),
            m.numeric<"customSonoffTpWgzba", SonoffTpWgzba>({
                name: "standby_brightness",
                cluster: "customSonoffTpWgzba",
                attribute: "screenStandbyBrightness",
                entityCategory: "config",
                description: "Screen brightness when the device is idle.",
                valueMin: sonoffTpWgzbaBrightnessRange.min,
                valueMax: sonoffTpWgzbaBrightnessRange.max,
                valueStep: sonoffTpWgzbaBrightnessRange.step,
            }),
            m.numeric<"customSonoffTpWgzba", SonoffTpWgzba>({
                name: "active_brightness",
                cluster: "customSonoffTpWgzba",
                attribute: "screenWorkingBrightness",
                entityCategory: "config",
                description: "Screen brightness when the device is active.",
                valueMin: sonoffTpWgzbaBrightnessRange.min,
                valueMax: sonoffTpWgzbaBrightnessRange.max,
                valueStep: sonoffTpWgzbaBrightnessRange.step,
            }),
            m.binary<"customSonoffTpWgzba", SonoffTpWgzba>({
                name: "night_mode",
                cluster: "customSonoffTpWgzba",
                attribute: "screenNightModeEnable",
                entityCategory: "config",
                description: "Reduce screen brightness during the scheduled period.",
                valueOn: ["enable", 0x01],
                valueOff: ["disable", 0x00],
            }),
            sonoffExtend.tpWgzbaTimePeriod(
                "customSonoffTpWgzba",
                "night_mode_period",
                "screenNightModePeriod",
                "Period during which night mode brightness is used.",
            ),
            m.numeric<"customSonoffTpWgzba", SonoffTpWgzba>({
                name: "night_brightness",
                cluster: "customSonoffTpWgzba",
                attribute: "screenNightStandbyBrightness",
                entityCategory: "config",
                description: "Adjusts the screen brightness when the device is in standby during the scheduled period.",
                valueMin: sonoffTpWgzbaBrightnessRange.min,
                valueMax: sonoffTpWgzbaBrightnessRange.max,
                valueStep: sonoffTpWgzbaBrightnessRange.step,
            }),
            m.binary<"customSonoffTpWgzba", SonoffTpWgzba>({
                name: "bluetooth_pairing",
                cluster: "customSonoffTpWgzba",
                attribute: "btPairingBroadcastReq",
                entityCategory: "config",
                description: "Start or stop Bluetooth pairing broadcast.",
                valueOn: ["start", 0x01],
                valueOff: ["stop", 0x00],
            }),
            sonoffExtend.tpWgzbaTemperatureControlHistory(),
            sonoffExtend.tpWgzbaFactoryReset(),
        ],
        ota: true,
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["hvacThermostat"]);
            // await reporting.thermostatTemperature(endpoint);
            await endpoint.read("hvacThermostat", ["localTemperatureCalibration"]);
            const customAttributes: (keyof SonoffTpWgzba["attributes"])[] = [
                "childLock",
                "btPairingBroadcastReq",
                "openWindow",
                "frostProtectionTemperature",
                "temporaryMode",
                "temporaryModeTime",
                "temporaryModeTemp",
                "weeklyScheduleActiveNum",
                "temperatureControlThreshold",
                "radarSensitivityLevel",
                "radarDoNotDisturbEnable",
                "radarDoNotDisturbPeriod",
                "screenWorkingBrightness",
                "screenStandbyBrightness",
                "screenNightStandbyBrightness",
                "screenNightModeEnable",
                "screenNightModePeriod",
                "relayOutputType",
                "remoteAttributeLinkage",
                "currentNtcTemperature",
                "overheatProtectionTemperature",
                "overheatProtectionEnable",
                "radarEnable",
            ];
            if (featureGates.tpwgzba_support_iteration(device)) {
                customAttributes.push("antiStuckEnable", "antiStuckSchedule", "holidayEnable", "holidaySchedule", "defaultDisplayPage");
                await readAttributesInBatches("msOccupancySensing", ["ultrasonicOToUDelay"], endpoint);
            }
            await readAttributesInBatches<"customSonoffTpWgzba", SonoffTpWgzba>("customSonoffTpWgzba", customAttributes, endpoint);
        },
    },
    {
        zigbeeModel: ["TRV-ZBL"],
        model: "TRV-ZBL",
        vendor: "SONOFF",
        description: "Zigbee thermostatic radiator valve",
        extend: [
            m.thermostat({
                localTemperature: {
                    configure: {reporting: {min: 0, max: "1_HOUR", change: 50}},
                },
                localTemperatureCalibration: {
                    values: sonoffTrvzbtLocalTemperatureCalibrationRange,
                    configure: {reporting: false},
                },
                setpoints: {
                    values: {occupiedHeatingSetpoint: sonoffTrvzbtTargetTemperatureRange},
                    configure: {reporting: {min: 0, max: "1_HOUR", change: 10}},
                },
                systemMode: {
                    values: ["off", "auto", "heat"],
                    configure: {reporting: {min: 10, max: "1_HOUR", change: 0}},
                },
                runningState: {values: ["idle", "heat"], configure: {reporting: false}},
            }),
            m.battery({
                percentageReporting: false,
            }),
            m.deviceAddCustomCluster("customSonoffTrvzbt", {
                name: "customSonoffTrvzbt",
                ID: 0xfc11,
                attributes: {
                    childLock: {name: "childLock", ID: 0x0000, type: Zcl.DataType.BOOLEAN, write: true},
                    faultCode: {name: "faultCode", ID: 0x0010, type: Zcl.DataType.UINT32, max: 0xffffffff},
                    screenDirection: {name: "screenDirection", ID: 0x0021, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    openWindow: {name: "openWindow", ID: 0x6000, type: Zcl.DataType.BOOLEAN, write: true},
                    frostProtectionTemperature: {name: "frostProtectionTemperature", ID: 0x6002, type: Zcl.DataType.INT16, write: true, min: -32768},
                    idleSteps: {name: "idleSteps", ID: 0x6003, type: Zcl.DataType.UINT16, max: 0xffff},
                    closingSteps: {name: "closingSteps", ID: 0x6004, type: Zcl.DataType.UINT16, max: 0xffff},
                    valveOpeningLimitVoltage: {name: "valveOpeningLimitVoltage", ID: 0x6005, type: Zcl.DataType.UINT16, max: 0xffff},
                    valveClosingLimitVoltage: {name: "valveClosingLimitVoltage", ID: 0x6006, type: Zcl.DataType.UINT16, max: 0xffff},
                    valveMotorRunningVoltage: {name: "valveMotorRunningVoltage", ID: 0x6007, type: Zcl.DataType.UINT16, max: 0xffff},
                    valveOpeningDegree: {name: "valveOpeningDegree", ID: 0x600b, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    valveClosingDegree: {name: "valveClosingDegree", ID: 0x600c, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    temperatureTriggerOfValveOpening: {
                        name: "temperatureTriggerOfValveOpening",
                        ID: 0x6011,
                        type: Zcl.DataType.INT16,
                        write: true,
                        min: -32768,
                    },
                    temperatureControlMode: {name: "temperatureControlMode", ID: 0x6013, type: Zcl.DataType.ENUM8, write: true, max: 0xff},
                    temporaryMode: {name: "temporaryMode", ID: 0x6014, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    temporaryModeTime: {name: "temporaryModeTime", ID: 0x6015, type: Zcl.DataType.UINT32, write: true, max: 0xffffffff},
                    temporaryModeTemp: {name: "temporaryModeTemp", ID: 0x6016, type: Zcl.DataType.INT16, write: true, min: -32768},
                    lowBatteryValveState: {name: "lowBatteryValveState", ID: 0x601c, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    weeklyScheduleActiveNum: {name: "weeklyScheduleActiveNum", ID: 0x601d, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    remoteAttributeLinkage: {name: "remoteAttributeLinkage", ID: 0x601e, type: Zcl.DataType.ARRAY, write: true},
                    hvacMessageNotification: {name: "hvacMessageNotification", ID: 0x6030, type: Zcl.DataType.ARRAY},
                    heatPercentageHour: {name: "heatPercentageHour", ID: 0x6033, type: Zcl.DataType.UINT8, max: 0xff},
                    motorTravelCalibration: {name: "motorTravelCalibration", ID: 0x6036, type: Zcl.DataType.BOOLEAN, write: true},
                    motorTravelCalibrationStatus: {name: "motorTravelCalibrationStatus", ID: 0x6037, type: Zcl.DataType.UINT8, max: 0xff},
                    screenNightModeEnable: {name: "screenNightModeEnable", ID: 0x6026, type: Zcl.DataType.BOOLEAN, write: true},
                    screenNightModePeriod: {name: "screenNightModePeriod", ID: 0x6027, type: Zcl.DataType.STRUCT, write: true},
                    holidayEnable: {name: "holidayEnable", ID: 0x602b, type: Zcl.DataType.BOOLEAN, write: true},
                    holidaySchedule: {name: "holidaySchedule", ID: 0x602c, type: Zcl.DataType.STRUCT, write: true},
                    valveOpeningRatio: {name: "valveOpeningRatio", ID: 0x6040, type: Zcl.DataType.UINT8},
                    valveDirectControl: {name: "valveDirectControl", ID: 0x6041, type: Zcl.DataType.ARRAY, write: true},
                    deviceWorkMode: {name: "deviceWorkMode", ID: 0x0018, type: Zcl.DataType.UINT8},
                },
                commands: {
                    scheduleGroup: {name: "scheduleGroup", ID: 0x13, parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}]},
                },
                commandsResponse: {
                    scheduleGroup: {name: "scheduleGroup", ID: 0x13, parameters: [{name: "data", type: Zcl.BuffaloZclDataType.BUFFER}]},
                },
            }),
            sonoffExtend.trvzbtFaultCode(),
            m.enumLookup<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "screen_orientation",
                label: "Screen orientation",
                lookup: {standard: 0, flipped: 2},
                cluster: "customSonoffTrvzbt",
                attribute: "screenDirection",
                entityCategory: "config",
                description: "Select the display orientation.",
            }),
            m.binary<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "child_lock",
                cluster: "customSonoffTrvzbt",
                attribute: "childLock",
                entityCategory: "config",
                description: "Enables/disables physical input on the device",
                valueOn: ["LOCK", 0x01],
                valueOff: ["UNLOCK", 0x00],
            }),
            m.binary<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "open_window",
                cluster: "customSonoffTrvzbt",
                attribute: "openWindow",
                entityCategory: "config",
                description: "Automatically turns off the radiator when local temperature drops by more than 1.5°C in 5 minutes.",
                valueOn: ["ON", 0x01],
                valueOff: ["OFF", 0x00],
            }),
            m.numeric<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "frost_protection_temperature",
                cluster: "customSonoffTrvzbt",
                attribute: "frostProtectionTemperature",
                entityCategory: "config",
                description: "Minimum temperature at which to automatically turn on the radiator to prevent freezing.",
                valueMin: sonoffTrvzbtFrostProtectionTemperatureRange.min,
                valueMax: sonoffTrvzbtFrostProtectionTemperatureRange.max,
                valueStep: sonoffTrvzbtFrostProtectionTemperatureRange.step,
                unit: "°C",
                scale: 100,
            }),
            withConditionalExpose(sonoffExtend.remoteTemperatureSource("customSonoffTrvzbt"), featureGates.trvzbl_support_single_temperature),
            withConditionalExpose(sonoffExtend.remoteTemperatureSources(5), featureGates.trvzbl_support_iteration),
            m.enumLookup<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "device_work_mode",
                lookup: {
                    frost_protection: 0x02,
                    manual: 0x03,
                    schedule: 0x04,
                    temporary_manual: 0x05,
                    holiday: 0x06,
                    direct_control: 0x07,
                },
                cluster: "customSonoffTrvzbt",
                attribute: "deviceWorkMode",
                access: "STATE_GET",
                entityCategory: "diagnostic",
                description: "Operating mode reported by the device.",
            }),
            m.numeric<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "idle_steps",
                cluster: "customSonoffTrvzbt",
                attribute: "idleSteps",
                entityCategory: "diagnostic",
                description: "Number of steps used for calibration (no-load steps)",
                access: "STATE_GET",
            }),
            m.numeric<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "closing_steps",
                cluster: "customSonoffTrvzbt",
                attribute: "closingSteps",
                entityCategory: "diagnostic",
                description: "Number of steps it takes to close the valve",
                access: "STATE_GET",
            }),
            m.numeric<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "valve_opening_limit_voltage",
                cluster: "customSonoffTrvzbt",
                attribute: "valveOpeningLimitVoltage",
                entityCategory: "diagnostic",
                description: "Valve opening limit voltage",
                unit: "mV",
                access: "STATE_GET",
            }),
            m.numeric<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "valve_closing_limit_voltage",
                cluster: "customSonoffTrvzbt",
                attribute: "valveClosingLimitVoltage",
                entityCategory: "diagnostic",
                description: "Valve closing limit voltage",
                unit: "mV",
                access: "STATE_GET",
            }),
            m.numeric<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "valve_motor_running_voltage",
                cluster: "customSonoffTrvzbt",
                attribute: "valveMotorRunningVoltage",
                entityCategory: "diagnostic",
                description: "Valve motor running voltage",
                unit: "mV",
                access: "STATE_GET",
            }),
            m.numeric<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "heating_valve_position",
                cluster: "customSonoffTrvzbt",
                attribute: "valveOpeningDegree",
                entityCategory: "config",
                description: "Valve opening percentage during heating.",
                valueMin: 0,
                valueMax: 100,
                valueStep: 1,
                unit: "%",
            }),
            m.numeric<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "idle_valve_position",
                cluster: "customSonoffTrvzbt",
                attribute: "valveClosingDegree",
                entityCategory: "config",
                description:
                    "Valve opening percentage when not heating.Recommended: set the heating valve position higher than the idle valve position.",
                valueMin: 0,
                valueMax: 100,
                valueStep: 1,
                unit: "%",
            }),
            m.numeric<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "temperature_accuracy",
                cluster: "customSonoffTrvzbt",
                attribute: "temperatureTriggerOfValveOpening",
                entityCategory: "config",
                description:
                    "Temperature control accuracy. " +
                    "The range is -0.2 ~ -1°C, with an interval of 0.2, and the default is -1. " +
                    "If the temperature control accuracy is selected as -1°C (default value) and the target temperature is 26 degrees, " +
                    "then TRV-ZBL will close the valve when the room temperature reaches 26 degrees and open the valve at 25 degrees. " +
                    "If -0.4°C is chosen as the temperature control accuracy, then the valve will close when the room temperature reaches 26 degrees and open at 25.6 degrees. ",
                valueMin: -1,
                valueMax: -0.2,
                valueStep: 0.2,
                unit: "°C",
                scale: 100,
            }),
            m.binary<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "smart_temperature_control",
                cluster: "customSonoffTrvzbt",
                attribute: "temperatureControlMode",
                entityCategory: "config",
                description:
                    "Enable adaptive valve control using a PID algorithm. " +
                    'When enabled, "Valve Opening Percentage" and "Temperature Accuracy" are unavailable.',
                valueOn: ["ON", 0x02],
                valueOff: ["OFF", 0x01],
            }),
            sonoffExtend.trvzbtTemporaryMode(),
            m.enumLookup<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "low_battery_valve_state",
                lookup: {close: 0, open_30: 30},
                cluster: "customSonoffTrvzbt",
                attribute: "lowBatteryValveState",
                entityCategory: "config",
                description: "Fixed valve opening percentage used when the battery is too low to operate.",
            }),
            sonoffExtend.trvzbtWeeklySchedule(),
            sonoffExtend.trvzbtReadScheduleOnConfigure(),
            sonoffExtend.trvzbtRemoteTemperatureLinkage(),
            sonoffExtend.trvzbtHvacNotification(),
            m.numeric<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "heat_percentage_hour",
                cluster: "customSonoffTrvzbt",
                attribute: "heatPercentageHour",
                entityCategory: "diagnostic",
                description: "Heating percentage over the last hour",
                valueMin: 0,
                valueMax: 100,
                valueStep: 1,
                unit: "%",
                access: "STATE_GET",
            }),
            m.enumLookup<"customSonoffTrvzbt", SonoffTrvzbt>({
                name: "valve_travel_calibration",
                lookup: {calibrate: 0x01},
                cluster: "customSonoffTrvzbt",
                attribute: "motorTravelCalibration",
                access: "SET",
                entityCategory: "config",
                description: "Calibrates the valve travel range to ensure accurate opening and closing control.",
            }),
            sonoffExtend.trvValveOpening(),
            // The device configure function reads these switches only on supported firmware.
            withConditionalExpose(
                {
                    ...m.binary<"customSonoffTrvzbt", SonoffTrvzbt>({
                        name: "night_mode",
                        cluster: "customSonoffTrvzbt",
                        attribute: "screenNightModeEnable",
                        entityCategory: "config",
                        description: "Reduce screen brightness during the scheduled period.",
                        valueOn: ["enable", 0x01],
                        valueOff: ["disable", 0x00],
                    }),
                    configure: [],
                },
                featureGates.trvzbl_support_iteration,
            ),
            withConditionalExpose(
                sonoffExtend.tpWgzbaTimePeriod(
                    "customSonoffTrvzbt",
                    "night_mode_period",
                    "screenNightModePeriod",
                    "Period during which night mode brightness is used.",
                ),
                featureGates.trvzbl_support_iteration,
            ),
            withConditionalExpose(
                {
                    ...m.binary<"customSonoffTrvzbt", SonoffTrvzbt>({
                        name: "holiday_enabled",
                        label: "Holiday mode",
                        cluster: "customSonoffTrvzbt",
                        attribute: "holidayEnable",
                        entityCategory: "config",
                        description:
                            "When enabled, the thermostat applies your holiday heating settings at the scheduled start time and resumes normal heating control at the scheduled end time. The thermostat screen displays HO while holiday mode is active.",
                        valueOn: [true, 0x01],
                        valueOff: [false, 0x00],
                    }),
                    configure: [],
                },
                featureGates.trvzbl_support_iteration,
            ),
            withConditionalExpose(
                sonoffExtend.holidaySchedule({clusterName: "customSonoffTrvzbt", canSelectHeatingBehavior: true}),
                featureGates.trvzbl_support_iteration,
            ),
            withConditionalExpose(sonoffExtend.valveControl(), featureGates.trvzbl_support_iteration),
            sonoffExtend.motorTravelCalibrationStatus(),
        ],
        ota: true,
        configure: async (device) => {
            const endpoint = device.getEndpoint(1);
            const customAttributes: (keyof SonoffTrvzbt["attributes"])[] = [
                "childLock",
                "faultCode",
                "screenDirection",
                "openWindow",
                "frostProtectionTemperature",
                "idleSteps",
                "closingSteps",
                "valveOpeningLimitVoltage",
                "valveClosingLimitVoltage",
                "valveMotorRunningVoltage",
                "valveOpeningDegree",
                "valveClosingDegree",
                "temperatureTriggerOfValveOpening",
                "temperatureControlMode",
                "temporaryMode",
                "temporaryModeTemp",
                "lowBatteryValveState",
                "weeklyScheduleActiveNum",
                "remoteAttributeLinkage",
                "heatPercentageHour",
                "motorTravelCalibrationStatus",
            ];
            if (featureGates.trvzbl_support_iteration(device)) {
                customAttributes.push("screenNightModePeriod", "holidayEnable", "holidaySchedule", "valveDirectControl", "screenNightModeEnable");
            }
            await readAttributesInBatches<"customSonoffTrvzbt", SonoffTrvzbt>("customSonoffTrvzbt", customAttributes, endpoint);
        },
    },
    {
        zigbeeModel: ["S60ZBTPF"],
        model: "S60ZBTPF",
        vendor: "SONOFF",
        description: "Zigbee smart plug",
        version: "0.0.1",
        fromZigbee: [fzLocal.on_off_clear_electricity, fz.metering],
        exposes: [e.energy()],
        extend: [
            m.onOff({
                powerOnBehavior: true,
                skipDuplicateTransaction: true,
                configureReporting: true,
            }),
            sonoffExtend.addCustomClusterEwelink(),
            withConditionalExpose(
                m.binary<"customClusterEwelink", SonoffEwelink>({
                    name: "child_lock",
                    cluster: "customClusterEwelink",
                    attribute: "childLock",
                    entityCategory: "config",
                    description: "Enables/disables physical input on the device",
                    valueOn: ["LOCK", 0x01],
                    valueOff: ["UNLOCK", 0x00],
                }),
                featureGates.s60zbtp_support_child_lock,
            ),
            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "network_indicator",
                cluster: "customClusterEwelink",
                attribute: "networkLed",
                description: "Network indicator settings, turn off/on the blue online status network indicator.",
                entityCategory: "config",
                valueOff: [false, 0],
                valueOn: [true, 1],
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "current",
                cluster: "customClusterEwelink",
                attribute: "acCurrentCurrentValue",
                description: "Current",
                unit: "A",
                access: "STATE_GET",
                // https://github.com/Koenkk/zigbee2mqtt/issues/28470#issuecomment-3369116710
                reporting: {min: "10_SECONDS", max: "MAX", change: 2},
                fzConvert: (model, msg, publish, options, meta) => {
                    // Device keeps reporting a acCurrentCurrentValue after turning OFF.
                    // Make sure power = 0 when turned OFF
                    // https://github.com/Koenkk/zigbee2mqtt/issues/28470
                    if ("acCurrentCurrentValue" in msg.data) {
                        return {current: meta.state.state === "ON" ? msg.data.acCurrentCurrentValue / 1000 : 0};
                    }
                },
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "voltage",
                cluster: "customClusterEwelink",
                attribute: "acCurrentVoltageValue",
                description: "Voltage",
                unit: "V",
                scale: 1000,
                access: "STATE_GET",
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "power",
                cluster: "customClusterEwelink",
                attribute: "acCurrentPowerValue",
                description: "Active power",
                unit: "W",
                access: "STATE_GET",
                reporting: {min: "10_SECONDS", max: "MAX", change: 1},
                fzConvert: (model, msg, publish, options, meta) => {
                    // Device keeps reporting a acCurrentPowerValue after turning OFF.
                    // Make sure power = 0 when turned OFF
                    // https://github.com/Koenkk/zigbee2mqtt/issues/28470
                    if ("acCurrentPowerValue" in msg.data) {
                        return {power: meta.state.state === "ON" ? msg.data.acCurrentPowerValue / 1000 : 0};
                    }
                },
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "energy_yesterday",
                label: "Energy yesterday",
                homeassistant: {name: "Energy yesterday", stateClass: null},
                cluster: "customClusterEwelink",
                attribute: "energyYesterday",
                description: "Electricity consumption for the yesterday",
                unit: "kWh",
                scale: 1000,
                access: "STATE_GET",
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "energy_today",
                label: "Energy today",
                homeassistant: {name: "Energy today"},
                cluster: "customClusterEwelink",
                attribute: "energyToday",
                description: "Electricity consumption for the day",
                unit: "kWh",
                scale: 1000,
                access: "STATE_GET",
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "energy_month",
                label: "Energy this month",
                homeassistant: {name: "Energy this month"},
                cluster: "customClusterEwelink",
                attribute: "energyMonth",
                description: "Electricity consumption for the month",
                unit: "kWh",
                scale: 1000,
                access: "STATE_GET",
            }),
            sonoffExtend.inchingControlSet(),
            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "outlet_control_protect",
                cluster: "customClusterEwelink",
                attribute: "outlet_control_protect",
                description: "Outlet overload protection Settings",
                valueOff: [false, 0],
                valueOn: [true, 1],
                entityCategory: "config",
            }),
            sonoffExtend.overloadProtection(4000, 17),
        ],
        ota: true,
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff", "customClusterEwelink", "seMetering"]);
            await reporting.onOff(endpoint, {min: 1, max: 1800, change: 0});
            await endpoint.read<"customClusterEwelink", SonoffEwelink>(
                "customClusterEwelink",
                ["acCurrentCurrentValue", "acCurrentVoltageValue", "acCurrentPowerValue", 0x7003, "outlet_control_protect"],
                defaultResponseOptions,
            );
            await endpoint.configureReporting<"customClusterEwelink", SonoffEwelink>("customClusterEwelink", [
                {attribute: "energyMonth", minimumReportInterval: 60, maximumReportInterval: 3600, reportableChange: 50},
                {attribute: "energyYesterday", minimumReportInterval: 60, maximumReportInterval: 3600, reportableChange: 50},
                {attribute: "energyToday", minimumReportInterval: 60, maximumReportInterval: 3600, reportableChange: 50},
            ]);
            await endpoint.read("seMetering", ["multiplier", "divisor"]);
            await reporting.currentSummDelivered(endpoint);
        },
    },
    {
        zigbeeModel: ["S60ZBTPG"],
        model: "S60ZBTPG",
        vendor: "SONOFF",
        description: "Zigbee smart plug",
        fromZigbee: [fzLocal.on_off_clear_electricity, fz.metering],
        exposes: [e.energy()],
        extend: [
            m.onOff({
                powerOnBehavior: true,
                skipDuplicateTransaction: true,
                configureReporting: true,
            }),
            sonoffExtend.addCustomClusterEwelink(),
            withConditionalExpose(
                m.binary<"customClusterEwelink", SonoffEwelink>({
                    name: "child_lock",
                    cluster: "customClusterEwelink",
                    attribute: "childLock",
                    entityCategory: "config",
                    description: "Enables/disables physical input on the device",
                    valueOn: ["LOCK", 0x01],
                    valueOff: ["UNLOCK", 0x00],
                }),
                featureGates.s60zbtp_support_child_lock,
            ),
            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "network_indicator",
                cluster: "customClusterEwelink",
                attribute: "networkLed",
                description: "Network indicator settings, turn off/on the blue online status network indicator.",
                entityCategory: "config",
                valueOff: [false, 0],
                valueOn: [true, 1],
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "current",
                cluster: "customClusterEwelink",
                attribute: "acCurrentCurrentValue",
                description: "Current",
                unit: "A",
                access: "STATE_GET",
                // https://github.com/Koenkk/zigbee2mqtt/issues/28470#issuecomment-3369116710
                reporting: {min: "10_SECONDS", max: "MAX", change: 2},
                fzConvert: (model, msg, publish, options, meta) => {
                    // Device keeps reporting a acCurrentCurrentValue after turning OFF.
                    // Make sure power = 0 when turned OFF
                    // https://github.com/Koenkk/zigbee2mqtt/issues/28470
                    if ("acCurrentCurrentValue" in msg.data) {
                        return {current: meta.state.state === "ON" ? msg.data.acCurrentCurrentValue / 1000 : 0};
                    }
                },
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "voltage",
                cluster: "customClusterEwelink",
                attribute: "acCurrentVoltageValue",
                description: "Voltage",
                unit: "V",
                scale: 1000,
                access: "STATE_GET",
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "power",
                cluster: "customClusterEwelink",
                attribute: "acCurrentPowerValue",
                description: "Active power",
                unit: "W",
                access: "STATE_GET",
                reporting: {min: "10_SECONDS", max: "MAX", change: 0},
                fzConvert: (model, msg, publish, options, meta) => {
                    // Device keeps reporting a acCurrentPowerValue after turning OFF.
                    // Make sure power = 0 when turned OFF
                    // https://github.com/Koenkk/zigbee2mqtt/issues/28470
                    if ("acCurrentPowerValue" in msg.data) {
                        return {power: meta.state.state === "ON" ? msg.data.acCurrentPowerValue / 1000 : 0};
                    }
                },
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "energy_yesterday",
                label: "Energy yesterday",
                homeassistant: {name: "Energy yesterday", stateClass: null},
                cluster: "customClusterEwelink",
                attribute: "energyYesterday",
                description: "Electricity consumption for the yesterday",
                unit: "kWh",
                scale: 1000,
                access: "STATE_GET",
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "energy_today",
                label: "Energy today",
                homeassistant: {name: "Energy today"},
                cluster: "customClusterEwelink",
                attribute: "energyToday",
                description: "Electricity consumption for the day",
                unit: "kWh",
                scale: 1000,
                access: "STATE_GET",
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "energy_month",
                label: "Energy this month",
                homeassistant: {name: "Energy this month"},
                cluster: "customClusterEwelink",
                attribute: "energyMonth",
                description: "Electricity consumption for the month",
                unit: "kWh",
                scale: 1000,
                access: "STATE_GET",
            }),
            sonoffExtend.inchingControlSet(),
            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "outlet_control_protect",
                cluster: "customClusterEwelink",
                attribute: "outlet_control_protect",
                description: "Outlet overload protection Settings",
                valueOff: [false, 0],
                valueOn: [true, 1],
                entityCategory: "config",
            }),
            sonoffExtend.overloadProtection(3250, 14),
        ],
        ota: true,
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff", "customClusterEwelink", "seMetering"]);
            await reporting.onOff(endpoint, {min: 1, max: 1800, change: 0});
            await endpoint.read<"customClusterEwelink", SonoffEwelink>(
                "customClusterEwelink",
                ["acCurrentCurrentValue", "acCurrentVoltageValue", "acCurrentPowerValue", 0x7003, "outlet_control_protect"],
                defaultResponseOptions,
            );
            await endpoint.configureReporting<"customClusterEwelink", SonoffEwelink>("customClusterEwelink", [
                {attribute: "energyMonth", minimumReportInterval: 60, maximumReportInterval: 3600, reportableChange: 50},
                {attribute: "energyYesterday", minimumReportInterval: 60, maximumReportInterval: 3600, reportableChange: 50},
                {attribute: "energyToday", minimumReportInterval: 60, maximumReportInterval: 3600, reportableChange: 50},
            ]);
            await endpoint.read("seMetering", ["multiplier", "divisor"]);
            await reporting.currentSummDelivered(endpoint);
        },
    },
    {
        zigbeeModel: ["SWV"],
        model: "SWV",
        vendor: "SONOFF",
        description: "Zigbee smart water valve",
        fromZigbee: [fz.flow],
        toZigbee: [tzLocal.on_off_fixed_on_time],
        exposes: [e.numeric("flow", ea.STATE).withDescription("Current water flow").withUnit("m³/h")],
        extend: [
            m.battery(),
            m.onOff({
                powerOnBehavior: false,
                skipDuplicateTransaction: true,
                configureReporting: true,
            }),
            sonoffExtend.addCustomClusterEwelink(),
            m.enumLookup({
                name: "current_device_status",
                lookup: {normal_state: 0, water_shortage: 1, water_leakage: 2, "water_shortage & water_leakage": 3},
                cluster: "customClusterEwelink",
                attribute: {ID: 0x500c, type: 0x20},
                description: "The water valve is in normal state, water shortage or water leakage",
                access: "STATE_GET",
            }),
            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "auto_close_when_water_shortage",
                cluster: "customClusterEwelink",
                attribute: "lackWaterCloseValveTimeout",
                description:
                    "Automatically shut down the water valve after the water shortage exceeds 30 minutes. Requires firmware version 1.0.4 or later!",
                valueOff: ["DISABLE", 0],
                valueOn: ["ENABLE", 30],
            }),
            sonoffExtend.cyclicTimedIrrigation(),
            sonoffExtend.cyclicQuantitativeIrrigation(),
            m.numeric({
                name: "real_time_irrigation_duration",
                cluster: "customClusterEwelink",
                attribute: {ID: 0x5006, type: Zcl.DataType.UINT32},
                description: "Duration of the last/current irrigation session",
                access: "STATE",
                unit: "s",
            }),
            m.numeric({
                name: "real_time_irrigation_volume",
                cluster: "customClusterEwelink",
                attribute: {ID: 0x5007, type: Zcl.DataType.UINT32},
                description: "Volume of the last/current irrigation session",
                access: "STATE",
                unit: "L",
            }),
            m.numeric({
                name: "irrigation_start_time",
                cluster: "customClusterEwelink",
                attribute: {ID: 0x500d, type: Zcl.DataType.UINT32},
                description: "Start time of the last/current irrigation session (Unix timestamp)",
                access: "STATE",
            }),
            m.numeric({
                name: "irrigation_end_time",
                cluster: "customClusterEwelink",
                attribute: {ID: 0x500e, type: Zcl.DataType.UINT32},
                description: "End time of the last irrigation session (Unix timestamp)",
                access: "STATE",
            }),
            m.numeric({
                name: "daily_irrigation_volume",
                cluster: "customClusterEwelink",
                attribute: {ID: 0x500f, type: Zcl.DataType.UINT32},
                description: "Total irrigation volume today",
                access: "STATE",
                unit: "L",
            }),
            m.binary({
                name: "valve_work_state",
                cluster: "customClusterEwelink",
                attribute: {ID: 0x5010, type: Zcl.DataType.BOOLEAN},
                description:
                    "Current valve work state, this turns on when a Cyclic timed or quantitative irrigation program is running, and turns off when the program is complete.",
                access: "STATE",
                valueOn: ["working", 1],
                valueOff: ["idle", 0],
            }),
        ],
        ota: true,
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genPowerCfg", "genOnOff"]);
            await reporting.bind(endpoint, coordinatorEndpoint, ["msFlowMeasurement"]);
            await reporting.onOff(endpoint, {min: 1, max: 1800, change: 0});
            await endpoint.read("customClusterEwelink", [0x500c]).catch((error) => {
                logger.warning(`SWV read customClusterEwelink(current_device_status) failed: ${error}`, NS);
            });
            await endpoint.read("customClusterEwelink", [0x5011]).catch((error) => {
                logger.warning(`SWV read customClusterEwelink(lackWaterCloseValveTimeout) failed: ${error}`, NS);
            });
        },
    },
    {
        zigbeeModel: ["ZBMicro"],
        model: "ZBMicro",
        vendor: "SONOFF",
        description: "Zigbee USB repeater plug",
        extend: [
            m.onOff(),
            sonoffExtend.addCustomClusterEwelink(),
            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "rf_turbo_mode",
                cluster: "customClusterEwelink",
                attribute: "radioPowerWithManuCode",
                zigbeeCommandOptions: manufacturerOptions,
                description: "Enable/disable Radio power turbo mode",
                valueOff: [false, 0x09],
                valueOn: [true, 0x14],
                entityCategory: "config",
            }),
            sonoffExtend.inchingControlSet(),
        ],
        ota: true,
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff"]);
            await reporting.onOff(endpoint, {min: 1, max: 1800, change: 0});
            await endpoint.read<"customClusterEwelink", SonoffEwelink>("customClusterEwelink", ["radioPowerWithManuCode"], manufacturerOptions);
        },
    },
    {
        whiteLabel: [{model: "MINI-ZBD", vendor: "SONOFF", fingerprint: [{modelID: "MINI-ZBD", manufacturerName: "SONOFF"}]}],
        zigbeeModel: ["ZBMINIR2", "MINI-ZBD"],
        model: "ZBMINIR2",
        vendor: "SONOFF",
        description: "Zigbee smart switch",
        exposes: [],
        extend: [
            m.onOff({configureReporting: false}),
            sonoffExtend.addCustomClusterEwelink(),
            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "network_indicator",
                cluster: "customClusterEwelink",
                attribute: "networkLed",
                description: "Network indicator Settings, turn off/turn on the online network indicator.",
                entityCategory: "config",
                valueOff: [false, 0],
                valueOn: [true, 1],
            }),
            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "turbo_mode",
                cluster: "customClusterEwelink",
                attribute: "radioPower",
                description: "Enable/disable Radio power turbo mode",
                entityCategory: "config",
                valueOff: [false, 0x09],
                valueOn: [true, 0x14],
            }),
            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "delayed_power_on_state",
                cluster: "customClusterEwelink",
                attribute: "delayedPowerOnState",
                description: "Delayed Power-on State",
                entityCategory: "config",
                valueOff: [false, 0],
                valueOn: [true, 1],
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "delayed_power_on_time",
                cluster: "customClusterEwelink",
                attribute: "delayedPowerOnTime",
                description: "Delayed Power-on time",
                entityCategory: "config",
                valueMin: 0.5,
                valueMax: 3599.5,
                valueStep: 0.5,
                unit: "seconds",
                scale: 2,
                fzConvert: delayedPowerOnTimeFzConvert(),
            }),
            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "detach_relay_mode",
                cluster: "customClusterEwelink",
                attribute: "detachRelayMode",
                description: "Enable/Disable detach relay mode",
                entityCategory: "config",
                valueOff: [false, 0],
                valueOn: [true, 1],
            }),
            sonoffExtend.externalSwitchTriggerMode(),
            sonoffExtend.inchingControlSet(),
            sonoffExtend.externalSwitchActions({gate: featureGates.zbminir2_external_switch_actions}),
        ],
        ota: true,
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff", "customClusterEwelink"]);
            await reporting.onOff(endpoint, {min: 1, max: 1800, change: 0});
            await endpoint.read<"customClusterEwelink", SonoffEwelink>("customClusterEwelink", ["externalTriggerMode"], defaultResponseOptions);
        },
    },
    {
        zigbeeModel: ["ZBM5-1C-120", "ZBM5-1C-80/86"],
        whiteLabel: [
            {
                model: "ZBM5-1C-80/86",
                vendor: "SONOFF",
                description: "Zigbee Smart one-channel wall switch (type 80/86)",
                fingerprint: [{modelID: "ZBM5-1C-80/86"}],
            },
        ],
        model: "ZBM5-1C-120",
        vendor: "SONOFF",
        description: "Zigbee Smart one-channel wall switch (type 120)",
        ota: true,
        extend: [
            sonoffExtend.externalSwitchActions({gate: featureGates.zbm5_external_switch_actions, withSwitchOnOff: false}),
            sonoffExtend.singlePressOnly({gate: featureGates.zbm5_external_switch_actions}),
            m.onOff(),
            sonoffExtend.addCustomClusterEwelink(),
            m.enumLookup<"customClusterEwelink", SonoffEwelink>({
                name: "device_work_mode",
                lookup: {"Zigbee end device": 0, "Zigbee router": 1},
                cluster: "customClusterEwelink",
                attribute: "deviceWorkMode",
                description: "The device runs as a Zigbee End device or Zigbee router.",
                access: "STATE_GET",
            }),
            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "network_indicator",
                cluster: "customClusterEwelink",
                attribute: "networkLed",
                description: "Network indicator settings, turn off/on the blue online status network indicator.",
                valueOff: [false, 0],
                valueOn: [true, 1],
                entityCategory: "config",
            }),
            sonoffExtend.detachRelayModeControl(1),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint1 = device.getEndpoint(1);
            utils.attachOutputCluster(device, endpoint1, "genOnOff");
            device.save();
            await reporting.bind(endpoint1, coordinatorEndpoint, ["genOnOff", "customClusterEwelink"]);
            await reporting.onOff(endpoint1, {min: 1, max: 1800, change: 0});
            await endpoint1.read("genOnOff", [0x0000, 0x4003], defaultResponseOptions);
            await endpoint1.read("customClusterEwelink", [0x0010, 0x0018, 0x0019], defaultResponseOptions);
        },
    },
    {
        zigbeeModel: ["ZBM5-2C-120", "ZBM5-2C-80/86"],
        whiteLabel: [
            {
                model: "ZBM5-2C-80/86",
                vendor: "SONOFF",
                description: "Zigbee Smart two-channel wall switch (type 80/86)",
                fingerprint: [{modelID: "ZBM5-2C-80/86"}],
            },
        ],
        model: "ZBM5-2C-120",
        vendor: "SONOFF",
        description: "Zigbee Smart two-channel wall switch (type 120)",
        exposes: [],
        ota: true,
        extend: [
            m.deviceEndpoints({endpoints: {l1: 1, l2: 2}}),
            sonoffExtend.externalSwitchActions({
                endpointNames: ["l1", "l2"],
                gate: featureGates.zbm5_external_switch_actions,
                withSwitchOnOff: false,
            }),
            sonoffExtend.singlePressOnly({endpointNames: ["l1", "l2"], gate: featureGates.zbm5_external_switch_actions}),
            m.onOff({endpointNames: ["l1", "l2"]}),
            sonoffExtend.addCustomClusterEwelink(),
            m.enumLookup<"customClusterEwelink", SonoffEwelink>({
                name: "device_work_mode",
                lookup: {"Zigbee end device": 0, "Zigbee router": 1},
                cluster: "customClusterEwelink",
                attribute: "deviceWorkMode",
                description: "The device runs as a Zigbee End device or Zigbee router.",
                access: "STATE_GET",
            }),
            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "network_indicator",
                cluster: "customClusterEwelink",
                attribute: "networkLed",
                description: "Network indicator settings, turn off/on the blue online status network indicator.",
                valueOff: [false, 0],
                valueOn: [true, 1],
                entityCategory: "config",
            }),
            sonoffExtend.detachRelayModeControl(2),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint1 = device.getEndpoint(1);
            utils.attachOutputCluster(device, endpoint1, "genOnOff");
            const endpoint2 = device.getEndpoint(2);
            utils.attachOutputCluster(device, endpoint2, "genOnOff");
            device.save();
            await reporting.bind(endpoint1, coordinatorEndpoint, ["genOnOff", "customClusterEwelink"]);
            await reporting.onOff(endpoint1, {min: 1, max: 1800, change: 0});
            await endpoint1.read("genOnOff", [0x0000, 0x4003], defaultResponseOptions);
            await endpoint1.read("customClusterEwelink", [0x0010, 0x0018, 0x0019], defaultResponseOptions);
            await reporting.bind(endpoint2, coordinatorEndpoint, ["genOnOff"]);
            await reporting.onOff(endpoint2, {min: 1, max: 1805, change: 0});
            await endpoint2.read("genOnOff", [0x0000, 0x4003], defaultResponseOptions);
        },
    },
    {
        zigbeeModel: ["ZBM5-3C-120", "ZBM5-3C-80/86"],
        whiteLabel: [
            {
                model: "ZBM5-3C-80/86",
                vendor: "SONOFF",
                description: "Zigbee Smart three-channel wall switch (type 80/86)",
                fingerprint: [{modelID: "ZBM5-3C-80/86"}],
            },
        ],
        model: "ZBM5-3C-120",
        vendor: "SONOFF",
        description: "Zigbee Smart three-channel wall switch (type 120)",
        exposes: [],
        ota: true,
        extend: [
            m.deviceEndpoints({endpoints: {l1: 1, l2: 2, l3: 3}}),
            sonoffExtend.externalSwitchActions({
                endpointNames: ["l1", "l2", "l3"],
                gate: featureGates.zbm5_external_switch_actions,
                withSwitchOnOff: false,
            }),
            sonoffExtend.singlePressOnly({endpointNames: ["l1", "l2", "l3"], gate: featureGates.zbm5_external_switch_actions}),
            m.onOff({endpointNames: ["l1", "l2", "l3"]}),
            sonoffExtend.addCustomClusterEwelink(),
            m.enumLookup<"customClusterEwelink", SonoffEwelink>({
                name: "device_work_mode",
                lookup: {"Zigbee end device": 0, "Zigbee router": 1},
                cluster: "customClusterEwelink",
                attribute: "deviceWorkMode",
                description: "The device runs as a Zigbee End device or Zigbee router.",
                access: "STATE_GET",
            }),
            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "network_indicator",
                cluster: "customClusterEwelink",
                attribute: "networkLed",
                description: "Network indicator settings, turn off/on the blue online status network indicator.",
                valueOff: [false, 0],
                valueOn: [true, 1],
                entityCategory: "config",
            }),
            sonoffExtend.detachRelayModeControl(3),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint1 = device.getEndpoint(1);
            utils.attachOutputCluster(device, endpoint1, "genOnOff");
            const endpoint2 = device.getEndpoint(2);
            utils.attachOutputCluster(device, endpoint2, "genOnOff");
            const endpoint3 = device.getEndpoint(3);
            utils.attachOutputCluster(device, endpoint3, "genOnOff");
            device.save();
            await reporting.bind(endpoint1, coordinatorEndpoint, ["genOnOff", "customClusterEwelink"]);
            await reporting.onOff(endpoint1, {min: 1, max: 1800, change: 0});
            await endpoint1.read("genOnOff", [0x0000, 0x4003], defaultResponseOptions);
            await endpoint1.read("customClusterEwelink", [0x0010, 0x0018, 0x0019], defaultResponseOptions);
            await reporting.bind(endpoint2, coordinatorEndpoint, ["genOnOff"]);
            await reporting.onOff(endpoint2, {min: 1, max: 1805, change: 0});
            await endpoint2.read("genOnOff", [0x0000, 0x4003], defaultResponseOptions);
            await reporting.bind(endpoint3, coordinatorEndpoint, ["genOnOff"]);
            await reporting.onOff(endpoint3, {min: 1, max: 1810, change: 0});
            await endpoint3.read("genOnOff", [0x0000, 0x4003], defaultResponseOptions);
        },
    },
    {
        zigbeeModel: ["MINI-ZBRBS"],
        model: "MINI-ZBRBS",
        vendor: "SONOFF",
        description: "Zigbee smart roller shutter switch",
        extend: [
            sonoffExtend.addCustomClusterEwelink(),
            m.windowCovering({controls: ["lift"], coverInverted: false}),
            m.enumLookup<"customClusterEwelink", SonoffEwelink>({
                name: "motor_travel_calibration_action",
                lookup: {
                    none: 0,
                    start_automatic: 2,
                    start_manual: 3,
                    clear: 4,
                    manual_2_fully_opened: 7,
                    manual_3_fully_closed: 8,
                },
                cluster: "customClusterEwelink",
                attribute: "motorTravelCalibrationAction",
                description: "Calibrates the motor stroke, or clears the current one.",
                access: "ALL",
            }),
            m.enumLookup<"customClusterEwelink", SonoffEwelink>({
                name: "motor_travel_calibration_status",
                lookup: {Uncalibrated: 0, Calibrated: 1},
                cluster: "customClusterEwelink",
                attribute: "motorTravelCalibrationStatus",
                description: "The calibration status of the curtain motor's stroke.",
                access: "STATE_GET",
            }),
            m.enumLookup<"customClusterEwelink", SonoffEwelink>({
                name: "moving",
                lookup: {stop: 0, forward: 1, reverse: 2},
                cluster: "customClusterEwelink",
                attribute: "motorRunStatus",
                description: "The motor's current operating status, such as forward rotation, reverse rotation, and stop.",
                access: "STATE_GET",
            }),
            // Firmware only supports edge and pulse (no following modes).
            sonoffExtend.externalSwitchTriggerMode({values: ["edge", "pulse"]}),
            sonoffExtend.zbrbsMotorReversal(),
            sonoffExtend.zbrbsUpperLimitCompensation(featureGates.zbrbs_upper_limit_compensation),
            withConditionalExpose(
                m.binary<"customClusterEwelink", SonoffEwelink>({
                    name: "single_switch_mode",
                    cluster: "customClusterEwelink",
                    attribute: "singleSwitchMode",
                    description:
                        "Single-button pulse mode: both external switch inputs toggle open/close on a short press, and move the curtain until the switch is released on a long press. Only effective while the external trigger mode is pulse.",
                    valueOn: [true, 1],
                    valueOff: [false, 0],
                    entityCategory: "config",
                }),
                featureGates.zbrbs_single_switch_mode,
            ),
        ],
        version: "0.0.2",
        ota: {
            // imageType is duplicated with SWV-ZFE/ZNE, so modelId is added to prevent OTA firmware error detection
            modelId: "MINI-ZBRBS",
        },
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            try {
                await endpoint.read<"customClusterEwelink", SonoffEwelink>(
                    "customClusterEwelink",
                    ["radioPower", 0x0016, 0x5012, 0x5013],
                    defaultResponseOptions,
                );
            } catch (e) {
                // Some MINI-ZBRBS units/firmware reject this read with ZCL status
                // UNSUP_CLUSTER (195), even though writing motorTravelCalibrationAction
                // on the same cluster works fine. Don't let this block the rest of
                // device configuration (binding/reporting set up by m.windowCovering()).
                logger.error(`Configure failed: ${e}`, NS);
            }
        },
    },
    {
        zigbeeModel: ["MINI-ZB2GS"],
        model: "MINI-ZB2GS",
        vendor: "SONOFF",
        description: "Zigbee dual-channel smart switch",
        exposes: [],
        ota: true,
        extend: [
            m.deviceEndpoints({endpoints: {l1: 1, l2: 2}}),
            sonoffExtend.externalSwitchActions({endpointNames: ["l1", "l2"], gate: featureGates.mini_zb2gs_external_switch_actions}),
            m.onOff({endpointNames: ["l1", "l2"]}),
            sonoffExtend.addCustomClusterEwelink(),
            sonoffExtend.externalSwitchTriggerMode({endpointNames: ["l1", "l2"]}),
            sonoffExtend.detachRelayModeControl(2),
            sonoffExtend.inchingControlSet({endpointNames: ["l1", "l2"]}),
            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "network_indicator",
                cluster: "customClusterEwelink",
                attribute: "networkLed",
                description: "Network indicator settings, turn off/on the blue online status network indicator.",
                valueOff: [false, 0],
                valueOn: [true, 1],
                entityCategory: "config",
            }),
            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "turbo_mode",
                cluster: "customClusterEwelink",
                attribute: "radioPower",
                description: "Enable/disable Radio power turbo mode",
                entityCategory: "config",
                valueOff: [false, 0x09],
                valueOn: [true, 0x14],
            }),
            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "delayed_power_on_state_channel_1",
                cluster: "customClusterEwelink",
                attribute: "delayedPowerOnState",
                description: "Delayed Power-on State(Channel 1)",
                entityCategory: "config",
                valueOff: [false, 0],
                valueOn: [true, 1],
                endpointName: "l1",
            }),
            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "delayed_power_on_state_channel_2",
                cluster: "customClusterEwelink",
                attribute: "delayedPowerOnState",
                description: "Delayed Power-on State(Channel 2)",
                entityCategory: "config",
                valueOff: [false, 0],
                valueOn: [true, 1],
                endpointName: "l2",
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "delayed_power_on_time",
                cluster: "customClusterEwelink",
                attribute: "delayedPowerOnTime",
                description: "Delayed Power-on time",
                entityCategory: "config",
                valueMin: 0.5,
                valueMax: 3599.5,
                valueStep: 0.5,
                unit: "seconds",
                scale: 2,
                endpointNames: ["l1", "l2"],
                fzConvert: delayedPowerOnTimeFzConvert(["l1", "l2"]),
            }),
            sonoffExtend.programmableStepperSequence(["1", "2", "3", "4"]),
        ],

        configure: async (device, coordinatorEndpoint) => {
            const endpoint1 = device.getEndpoint(1);
            await reporting.bind(endpoint1, coordinatorEndpoint, ["genOnOff", "customClusterEwelink"]);
            await reporting.onOff(endpoint1, {min: 1, max: 1800, change: 0});
            await endpoint1.read("genOnOff", [0x0000, 0x4003], defaultResponseOptions);
            await endpoint1.read("customClusterEwelink", [0x0014, 0x0015, 0x0016, 0x0019], defaultResponseOptions);
            await endpoint1.configureReporting<"customClusterEwelink", SonoffEwelink>("customClusterEwelink", [
                {attribute: "externalTriggerMode", minimumReportInterval: 0, maximumReportInterval: 3600, reportableChange: 1},
            ]);
            const endpoint2 = device.getEndpoint(2);
            await reporting.bind(endpoint2, coordinatorEndpoint, ["genOnOff", "customClusterEwelink"]);
            await reporting.onOff(endpoint2, {min: 1, max: 1800, change: 0});
            await endpoint2.read("genOnOff", [0x0000, 0x4003], defaultResponseOptions);
            await endpoint2.read("customClusterEwelink", [0x0014, 0x0015, 0x0016], defaultResponseOptions);
            await endpoint2.configureReporting<"customClusterEwelink", SonoffEwelink>("customClusterEwelink", [
                {attribute: "externalTriggerMode", minimumReportInterval: 0, maximumReportInterval: 3600, reportableChange: 1},
            ]);
        },
    },
    {
        zigbeeModel: ["MINI-ZB2GS-L"],
        model: "MINI-ZB2GS-L",
        vendor: "SONOFF",
        description: "Zigbee dual-channel smart switch",
        exposes: [],
        ota: true,
        extend: [
            m.deviceEndpoints({endpoints: {l1: 1, l2: 2}}),
            sonoffExtend.externalSwitchActions({endpointNames: ["l1", "l2"], gate: featureGates.mini_zb2gsl_external_switch_actions}),
            m.onOff({endpointNames: ["l1", "l2"]}),
            sonoffExtend.addCustomClusterEwelink(),
            sonoffExtend.externalSwitchTriggerMode({endpointNames: ["l1", "l2"]}),
            sonoffExtend.detachRelayModeControl(2),
            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "delayed_power_on_state_channel_1",
                cluster: "customClusterEwelink",
                attribute: "delayedPowerOnState",
                description: "Delayed Power-on State(Channel 1)",
                entityCategory: "config",
                valueOff: [false, 0],
                valueOn: [true, 1],
                endpointName: "l1",
            }),
            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "delayed_power_on_state_channel_2",
                cluster: "customClusterEwelink",
                attribute: "delayedPowerOnState",
                description: "Delayed Power-on State(Channel 2)",
                entityCategory: "config",
                valueOff: [false, 0],
                valueOn: [true, 1],
                endpointName: "l2",
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "delayed_power_on_time",
                cluster: "customClusterEwelink",
                attribute: "delayedPowerOnTime",
                description: "Delayed Power-on time",
                entityCategory: "config",
                valueMin: 0.5,
                valueMax: 3599.5,
                valueStep: 0.5,
                unit: "seconds",
                scale: 2,
                endpointNames: ["l1", "l2"],
                fzConvert: delayedPowerOnTimeFzConvert(["l1", "l2"]),
            }),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint1 = device.getEndpoint(1);
            await reporting.bind(endpoint1, coordinatorEndpoint, ["genOnOff", "customClusterEwelink"]);
            await reporting.onOff(endpoint1, {min: 1, max: 1800, change: 0});
            await endpoint1.read("genOnOff", [0x0000, 0x4003], defaultResponseOptions);
            await endpoint1.read("customClusterEwelink", [0x0014, 0x0015, 0x0016, 0x0019], defaultResponseOptions);
            await endpoint1.configureReporting<"customClusterEwelink", SonoffEwelink>("customClusterEwelink", [
                {attribute: "externalTriggerMode", minimumReportInterval: 0, maximumReportInterval: 3600, reportableChange: 1},
            ]);
            const endpoint2 = device.getEndpoint(2);
            await reporting.bind(endpoint2, coordinatorEndpoint, ["genOnOff", "customClusterEwelink"]);
            await reporting.onOff(endpoint2, {min: 1, max: 1800, change: 0});
            await endpoint2.read("genOnOff", [0x0000, 0x4003], defaultResponseOptions);
            await endpoint2.read("customClusterEwelink", [0x0014, 0x0015, 0x0016], defaultResponseOptions);
            await endpoint2.configureReporting<"customClusterEwelink", SonoffEwelink>("customClusterEwelink", [
                {attribute: "externalTriggerMode", minimumReportInterval: 0, maximumReportInterval: 3600, reportableChange: 1},
            ]);
        },
    },
    {
        zigbeeModel: ["MINI-ZBDIM"],
        model: "MINI-ZBDIM",
        vendor: "SONOFF",
        description: "Zigbee smart mini dimmer switch",
        extend: [
            m.light({
                effect: false,
                powerOnBehavior: true,
                configureReporting: true,
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "current",
                cluster: "customClusterEwelink",
                attribute: "acCurrentCurrentValue",
                description: "Current",
                unit: "A",
                valueStep: 0.01,
                scale: 1000,
                access: "STATE_GET",
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "voltage",
                cluster: "customClusterEwelink",
                attribute: "acCurrentVoltageValue",
                description: "Voltage",
                unit: "V",
                scale: 1000,
                access: "STATE_GET",
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "power",
                cluster: "customClusterEwelink",
                attribute: "acCurrentPowerValue",
                description: "Active power",
                unit: "W",
                scale: 1000,
                access: "STATE_GET",
                reporting: {min: "10_SECONDS", max: "MAX", change: 0},
            }),
            sonoffExtend.addCustomClusterEwelink(),
            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "delayed_power_on_state",
                cluster: "customClusterEwelink",
                attribute: "delayedPowerOnState",
                description: "Delayed Power-on State",
                entityCategory: "config",
                valueOff: [false, 0],
                valueOn: [true, 1],
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "delayed_power_on_time",
                cluster: "customClusterEwelink",
                attribute: "delayedPowerOnTime",
                description: "Delayed Power-on time",
                entityCategory: "config",
                valueMin: 0.5,
                valueMax: 3599.5,
                valueStep: 0.5,
                unit: "seconds",
                scale: 2,
                fzConvert: delayedPowerOnTimeFzConvert(),
            }),
            sonoffExtend.inchingControlSet({}, 86399.5),
            m.enumLookup<"customClusterEwelink", SonoffEwelink>({
                name: "external_trigger_mode",
                lookup: {edge: 0, pulse: 1, "double pulse": 3, "triple pulse": 4},
                cluster: "customClusterEwelink",
                attribute: "externalTriggerMode",
                access: "ALL",
                entityCategory: "config",
                description:
                    "External trigger mode, which can be one of edge, pulse,double pulse,triple pulse." +
                    "The appropriate triggering mode can be selected according to the type of external switch to achieve a better use experience.",
            }),
            m.enumLookup<"customClusterEwelink", SonoffEwelink>({
                name: "set_calibration_action",
                lookup: {start: [0x03, 0x01, 0x01, 0x01], stop: [0x03, 0x01, 0x01, 0x02]},
                cluster: "customClusterEwelink",
                attribute: "setCalibrationAction",
                description:
                    "After calibration, the light adjustment becomes smooth and consistent.. Takes about 2 minutes; device unavailable during calibration.",
                access: "SET",
                entityCategory: "config",
                fzConvert: () => {},
            }),
            m.enumLookup<"customClusterEwelink", SonoffEwelink>({
                name: "calibration_status",
                lookup: {uncalibrated: 0, calibrating: 1, calibration_failed: 2, calibrated: 3},
                cluster: "customClusterEwelink",
                attribute: "calibrationStatus",
                description: "Calibration status.",
                access: "STATE_GET",
                entityCategory: "diagnostic",
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "calibration_progress",
                access: "STATE_GET",
                cluster: "customClusterEwelink",
                attribute: "calibrationProgress",
                description: "Calibration progress.",
                entityCategory: "diagnostic",
                valueMin: 0,
                valueMax: 100,
                valueStep: 1,
                unit: "%",
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "min_brightness_threshold",
                access: "ALL",
                cluster: "customClusterEwelink",
                attribute: "minBrightnessThreshold",
                description: "Lowest brightness level mapped to 1 % on the dimmer slider.",
                entityCategory: "config",
                valueMin: 1,
                valueMax: 99,
                valueStep: 1,
                unit: "%",
                scale: 2.55,
                precision: 0,
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "max_brightness_threshold",
                access: "ALL",
                cluster: "customClusterEwelink",
                attribute: "maxBrightnessThreshold",
                description: "highest brightness level mapped to 100 % on the dimmer slider.",
                entityCategory: "config",
                valueMin: 2,
                valueMax: 100,
                valueStep: 1,
                unit: "%",
                scale: 2.55,
                precision: 0,
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "level_for_calibration",
                access: "STATE_GET",
                cluster: "customClusterEwelink",
                attribute: "levelForCalibration",
                description: "Brightness Calibration ensures your dimmer works within the optimal range for your specific bulb.",
                entityCategory: "diagnostic",
                valueMin: 1,
                valueMax: 100,
                valueStep: 1,
                unit: "%",
                scale: 2.55,
                precision: 0,
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "dimmer_transition_time",
                access: "ALL",
                cluster: "customClusterEwelink",
                attribute: "transitionTime",
                description: "Transition time",
                entityCategory: "config",
                valueMin: 0,
                valueMax: 5,
                valueStep: 0.1,
                unit: "s",
                scale: 10,
            }),
            m.enumLookup<"customClusterEwelink", SonoffEwelink>({
                name: "dimming_light_rate",
                lookup: {"1x": 1, "2x": 2, "3x": 3, "4x": 4, "5x": 5},
                cluster: "customClusterEwelink",
                attribute: "dimmingLightRate",
                description: "Speed of brightness change via external switch.",
                access: "ALL",
                entityCategory: "config",
                fzConvert: (model, msg) => {
                    // Device reports 0 until brightness calibration has been run
                    const rate = msg.data.dimmingLightRate;
                    if (rate >= 1 && rate <= 5) return {dimming_light_rate: `${rate}x`};
                },
            }),
        ],
        ota: true,
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await endpoint.read<"customClusterEwelink", SonoffEwelink>(
                "customClusterEwelink",
                [0x0016, 0x001e, 0x4001, 0x4002, 0x4003, 0x4006],
                defaultResponseOptions,
            );
        },
    },
    {
        zigbeeModel: ["SWV-ZFE", "SWV-ZFU"],
        model: "SWV-ZFE",
        vendor: "SONOFF",
        whiteLabel: [{model: "SWV-ZFU", vendor: "SONOFF", fingerprint: [{modelID: "SWV-ZFU"}]}],
        description: "Zigbee smart water valve",
        extend: [
            m.deviceAddCustomCluster("customClusterEwelink", {
                name: "customClusterEwelink",
                ID: 0xfc11,
                attributes: {
                    childLock: {name: "childLock", ID: 0x0000, type: Zcl.DataType.BOOLEAN, write: true},
                    realTimeIrrigationDuration: {name: "realTimeIrrigationDuration", ID: 0x5006, type: Zcl.DataType.UINT32},
                    realTimeIrrigationVolume: {name: "realTimeIrrigationVolume", ID: 0x5007, type: Zcl.DataType.UINT32},
                    valveAbnormalState: {name: "valveAbnormalState", ID: 0x500c, type: Zcl.DataType.UINT8},
                    rainDelayEndDatetime: {name: "rainDelayEndDatetime", ID: 0x5014, type: Zcl.DataType.UINT32},
                    hourIrrigationVolume: {name: "hourIrrigationVolume", ID: 0x501b, type: Zcl.DataType.UINT32},
                    hourIrrigationDuration: {name: "hourIrrigationDuration", ID: 0x501c, type: Zcl.DataType.UINT32},
                    manualDefaultSettings: {name: "manualDefaultSettings", ID: 0x501d, type: Zcl.DataType.ARRAY, write: true},
                    seasonalWateringAdjustment: {name: "seasonalWateringAdjustment", ID: 0x501e, type: Zcl.DataType.ARRAY, write: true},
                    irrigationScheduleStatus: {name: "irrigationScheduleStatus", ID: 0x501f, type: Zcl.DataType.ARRAY},
                    valveAlarmSettings: {name: "valveAlarmSettings", ID: 0x5020, type: Zcl.DataType.ARRAY, write: true},
                    unitOfWaterFlow: {name: "unitOfWaterFlow", ID: 0x5021, type: Zcl.DataType.UINT8, write: true},
                },
                commands: {
                    readRecord: {name: "readRecord", ID: 0x00, parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}]},
                    irrigationPlanSettings: {
                        name: "irrigationPlanSettings",
                        ID: 0x06,
                        parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}],
                    },
                    irrigationPlanRemove: {
                        name: "irrigationPlanRemove",
                        ID: 0x07,
                        parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}],
                    },
                    rainDelay: {name: "rainDelay", ID: 0x08, parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}]},
                },
                commandsResponse: {
                    irrigationPlanReport: {
                        name: "irrigationPlanReport",
                        ID: 0x09,
                        parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}],
                    },
                },
            }),
            // official cluster
            m.battery(),
            m.onOff({
                powerOnBehavior: false,
                skipDuplicateTransaction: true,
                configureReporting: false,
                // homeassistant: {type: "valve"},
                // needs https://github.com/Koenkk/zigbee2mqtt/pull/32367
            }),
            m.bindCluster({cluster: "genPollCtrl", clusterType: "input"}),
            sonoffExtend.swvznGenTimeCompatResponse(),

            // private attributes & commands
            m.binary<"customClusterEwelink", SonoffSwvzn>({
                name: "child_lock",
                cluster: "customClusterEwelink",
                attribute: "childLock",
                description: "Enables/disables physical input on the device",
                valueOn: ["LOCK", 0x01],
                valueOff: ["UNLOCK", 0x00],
                entityCategory: "config",
            }),
            sonoffExtend.valveAbnormalState(),
            sonoffExtend.waterFlowUnit(),
            sonoffExtend.manualDefaultSettings(true),
            sonoffExtend.irrigationPlanSettingsAndReport(true),
            sonoffExtend.irrigationPlanRemove(),
            sonoffExtend.irrigationScheduleStatus(true),
            sonoffExtend.rainDelay(),
            sonoffExtend.rainDelayEndDatetime(),
            sonoffExtend.seasonalWateringAdjustment(),
            sonoffExtend.valveAlarmSettings(),
            m.numeric<"customClusterEwelink", SonoffSwvzn>({
                name: "real_time_irrigation_duration",
                cluster: "customClusterEwelink",
                attribute: "realTimeIrrigationDuration",
                description: "Real-time irrigation duration",
                access: "STATE_GET",
                unit: "min",
                fzConvert: bigEndianNumericFzConvert("real_time_irrigation_duration", "realTimeIrrigationDuration"),
            }),
            m.numeric<"customClusterEwelink", SonoffSwvzn>({
                name: "real_time_irrigation_volume",
                cluster: "customClusterEwelink",
                attribute: "realTimeIrrigationVolume",
                description: "The amount of water irrigated in real time",
                access: "STATE_GET",
                unit: "L",
                fzConvert: bigEndianNumericFzConvert("real_time_irrigation_volume", "realTimeIrrigationVolume"),
            }),
            m.numeric<"customClusterEwelink", SonoffSwvzn>({
                name: "hour_irrigation_duration",
                cluster: "customClusterEwelink",
                attribute: "hourIrrigationDuration",
                description: "Hourly irrigation duration",
                access: "STATE_GET",
                unit: "min",
            }),
            m.numeric<"customClusterEwelink", SonoffSwvzn>({
                name: "hour_irrigation_volume",
                cluster: "customClusterEwelink",
                attribute: "hourIrrigationVolume",
                description: "Hourly irrigation volume",
                access: "STATE_GET",
                unit: "L",
            }),
            sonoffExtend.readSWVZFRecord(true),
        ],
        ota: {
            // imageType is duplicated with MINI-ZBRBS, so modelId is added to prevent OTA firmware error detection
            modelId: "SWV-ZFE",
        },
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            if (endpoint) {
                try {
                    await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff"]);
                } catch (error) {
                    logger.warning(`SWV-ZN genOnOff bind/reporting failed, continuing without reporting: ${error}`, NS);
                }

                await endpoint.read("genOnOff", ["onOff"]).catch((error) => {
                    logger.warning(`SWV-ZN read genOnOff.onOff failed: ${error}`, NS);
                });
                if (featureGates.swvzne_supports_unified_imperial_gallon(device)) {
                    await endpoint.read<"customClusterEwelink", SonoffSwvzn>("customClusterEwelink", ["unitOfWaterFlow"]).catch((error) => {
                        logger.warning(`SWV-ZN read customClusterEwelink.unitOfWaterFlow failed: ${error}`, NS);
                    });
                }
            }
        },
    },
    {
        zigbeeModel: ["SWV-ZF2"],
        model: "SWV-ZF2",
        vendor: "SONOFF",
        description: "Zigbee dual-channel smart water valve",
        extend: [
            m.deviceEndpoints({endpoints: {"1": 1, "2": 2}}),
            m.numeric({
                name: "flow",
                cluster: "msFlowMeasurement",
                attribute: "measuredValue",
                description: "Shared measured water flow across both outlets",
                unit: "m³/h",
                access: "STATE",
                fzConvert: (_model, msg) => {
                    if (msg.endpoint.ID !== 1 || !Object.hasOwn(msg.data, "measuredValue")) return;
                    // Null reports interleave with measured values; do not turn unknown flow into zero.
                    const value = msg.data.measuredValue;
                    return {flow: typeof value === "number" && Number.isFinite(value) && value >= 0 && value < 0xffff ? value / 10 : null};
                },
            }),
            m.deviceAddCustomCluster("customClusterEwelink", {
                name: "customClusterEwelink",
                ID: 0xfc11,
                attributes: {
                    childLock: {name: "childLock", ID: 0x0000, type: Zcl.DataType.BOOLEAN, write: true},
                    realTimeIrrigationDuration: {name: "realTimeIrrigationDuration", ID: 0x5006, type: Zcl.DataType.UINT32},
                    realTimeIrrigationVolume: {name: "realTimeIrrigationVolume", ID: 0x5007, type: Zcl.DataType.UINT32},
                    valveAbnormalState: {name: "valveAbnormalState", ID: 0x500c, type: Zcl.DataType.UINT8},
                    rainDelayEndDatetime: {name: "rainDelayEndDatetime", ID: 0x5014, type: Zcl.DataType.UINT32},
                    hourIrrigationVolume: {name: "hourIrrigationVolume", ID: 0x501b, type: Zcl.DataType.UINT32},
                    hourIrrigationDuration: {name: "hourIrrigationDuration", ID: 0x501c, type: Zcl.DataType.UINT32},
                    manualDefaultSettings: {name: "manualDefaultSettings", ID: 0x501d, type: Zcl.DataType.ARRAY, write: true},
                    seasonalWateringAdjustment: {name: "seasonalWateringAdjustment", ID: 0x501e, type: Zcl.DataType.ARRAY, write: true},
                    irrigationScheduleStatus: {name: "irrigationScheduleStatus", ID: 0x501f, type: Zcl.DataType.ARRAY},
                    valveAlarmSettings: {name: "valveAlarmSettings", ID: 0x5020, type: Zcl.DataType.ARRAY, write: true},
                    unitOfWaterFlow: {name: "unitOfWaterFlow", ID: 0x5021, type: Zcl.DataType.UINT8, write: true},
                },
                commands: {
                    readRecord: {name: "readRecord", ID: 0x00, parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}]},
                    irrigationPlanSettings: {
                        name: "irrigationPlanSettings",
                        ID: 0x06,
                        parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}],
                    },
                    irrigationPlanRemove: {
                        name: "irrigationPlanRemove",
                        ID: 0x07,
                        parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}],
                    },
                    rainDelay: {name: "rainDelay", ID: 0x08, parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}]},
                },
                commandsResponse: {
                    irrigationPlanReport: {
                        name: "irrigationPlanReport",
                        ID: 0x09,
                        parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}],
                    },
                    irrigationPlanRemovedReport: {
                        name: "irrigationPlanRemovedReport",
                        ID: 0x0a,
                        parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}],
                    },
                },
            }),

            // official cluster
            m.battery(),
            m.onOff({
                endpointNames: ["1", "2"],
                powerOnBehavior: false,
                skipDuplicateTransaction: true,
                configureReporting: false,
                // homeassistant: {type: "valve"},
                // needs https://github.com/Koenkk/zigbee2mqtt/pull/32367
            }),
            m.bindCluster({cluster: "genPollCtrl", clusterType: "input"}),
            sonoffExtend.swvznGenTimeCompatResponse(),

            // private attributes & commands
            m.binary<"customClusterEwelink", SonoffSwvzn>({
                name: "child_lock",
                cluster: "customClusterEwelink",
                attribute: "childLock",
                description: "Enables/disables physical input on the device",
                valueOn: ["LOCK", 0x01],
                valueOff: ["UNLOCK", 0x00],
                entityCategory: "config",
            }),
            sonoffExtend.valveAbnormalState(true),
            sonoffExtend.waterFlowUnit(),
            sonoffExtend.manualDefaultSettings(true),
            sonoffExtend.irrigationPlanSettingsAndReport(true, ["1", "2"]),
            sonoffExtend.irrigationPlanRemove(["1", "2"]),
            sonoffExtend.irrigationPlanRemovedReport(["1", "2"]),
            sonoffExtend.irrigationScheduleStatus(true, ["1", "2"]),
            sonoffExtend.rainDelay(),
            sonoffExtend.rainDelayEndDatetime(),
            sonoffExtend.seasonalWateringAdjustment(),
            sonoffExtend.valveAlarmSettings(),
            m.numeric<"customClusterEwelink", SonoffSwvzn>({
                name: "real_time_irrigation_duration",
                cluster: "customClusterEwelink",
                attribute: "realTimeIrrigationDuration",
                description: "Real-time irrigation duration",
                access: "STATE_GET",
                unit: "min",
                endpointNames: ["1", "2"],
            }),
            m.numeric<"customClusterEwelink", SonoffSwvzn>({
                name: "real_time_irrigation_volume",
                cluster: "customClusterEwelink",
                attribute: "realTimeIrrigationVolume",
                description: "The amount of water irrigated in real time",
                access: "STATE_GET",
                unit: "L",
            }),
            m.numeric<"customClusterEwelink", SonoffSwvzn>({
                name: "hour_irrigation_duration",
                cluster: "customClusterEwelink",
                attribute: "hourIrrigationDuration",
                description: "Hourly irrigation duration",
                access: "STATE_GET",
                unit: "min",
                endpointNames: ["1", "2"],
            }),
            m.numeric<"customClusterEwelink", SonoffSwvzn>({
                name: "hour_irrigation_volume",
                cluster: "customClusterEwelink",
                attribute: "hourIrrigationVolume",
                description: "Hourly irrigation volume",
                access: "STATE_GET",
                unit: "L",
            }),
            sonoffExtend.readSWVZFRecord(true, true),
        ],
        ota: true,
        configure: async (device, coordinatorEndpoint) => {
            for (const endpointId of [1, 2]) {
                const endpoint = device.getEndpoint(endpointId);
                if (!endpoint) {
                    logger.warning(`SWV-ZF2 endpoint ${endpointId} not found`, NS);
                    continue;
                }

                try {
                    await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff"]);
                } catch (error) {
                    logger.warning(`SWV-ZF2 genOnOff bind/reporting failed on endpoint ${endpointId}, continuing without reporting: ${error}`, NS);
                }

                await endpoint.read("genOnOff", ["onOff"]).catch((error) => {
                    logger.warning(`SWV-ZF2 read genOnOff.onOff failed on endpoint ${endpointId}: ${error}`, NS);
                });
            }

            const endpoint = device.getEndpoint(1);
            if (endpoint) {
                if (endpoint.supportsInputCluster("msFlowMeasurement")) {
                    try {
                        await reporting.bind(endpoint, coordinatorEndpoint, ["msFlowMeasurement"]);
                        await endpoint.configureReporting("msFlowMeasurement", [
                            {attribute: "measuredValue", minimumReportInterval: 10, maximumReportInterval: 3600, reportableChange: 1},
                        ]);
                    } catch (error) {
                        logger.warning(`SWV-ZF2 msFlowMeasurement bind/reporting failed: ${error}`, NS);
                    }
                }
                await endpoint.read("customClusterEwelink", [0x500c]).catch((error) => {
                    logger.warning(`SWV-ZF2 read customClusterEwelink(valveAbnormalState) failed: ${error}`, NS);
                });
                if (featureGates.swvzne_supports_unified_imperial_gallon(device)) {
                    await endpoint.read<"customClusterEwelink", SonoffSwvzn>("customClusterEwelink", ["unitOfWaterFlow"]).catch((error) => {
                        logger.warning(`SWV-ZF2 read customClusterEwelink.unitOfWaterFlow failed: ${error}`, NS);
                    });
                }
            }
        },
    },
    {
        zigbeeModel: ["SWV-ZNE", "SWV-ZNU"],
        model: "SWV-ZNE",
        vendor: "SONOFF",
        whiteLabel: [{model: "SWV-ZNU", vendor: "SONOFF", fingerprint: [{modelID: "SWV-ZNU"}]}],
        description: "Zigbee smart water valve",
        extend: [
            m.deviceAddCustomCluster("customClusterEwelink", {
                name: "customClusterEwelink",
                ID: 0xfc11,
                attributes: {
                    childLock: {name: "childLock", ID: 0x0000, type: Zcl.DataType.BOOLEAN, write: true},
                    realTimeIrrigationDuration: {name: "realTimeIrrigationDuration", ID: 0x5006, type: Zcl.DataType.UINT32},
                    realTimeIrrigationVolume: {name: "realTimeIrrigationVolume", ID: 0x5007, type: Zcl.DataType.UINT32},
                    rainDelayEndDatetime: {name: "rainDelayEndDatetime", ID: 0x5014, type: Zcl.DataType.UINT32},
                    hourIrrigationDuration: {name: "hourIrrigationDuration", ID: 0x501c, type: Zcl.DataType.UINT32},
                    manualDefaultSettings: {name: "manualDefaultSettings", ID: 0x501d, type: Zcl.DataType.ARRAY, write: true},
                    seasonalWateringAdjustment: {name: "seasonalWateringAdjustment", ID: 0x501e, type: Zcl.DataType.ARRAY, write: true},
                    irrigationScheduleStatus: {name: "irrigationScheduleStatus", ID: 0x501f, type: Zcl.DataType.ARRAY},
                },
                commands: {
                    readRecord: {name: "readRecord", ID: 0x00, parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}]},
                    irrigationPlanSettings: {
                        name: "irrigationPlanSettings",
                        ID: 0x06,
                        parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}],
                    },
                    irrigationPlanRemove: {
                        name: "irrigationPlanRemove",
                        ID: 0x07,
                        parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}],
                    },
                    rainDelay: {name: "rainDelay", ID: 0x08, parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}]},
                },
                commandsResponse: {
                    irrigationPlanReport: {
                        name: "irrigationPlanReport",
                        ID: 0x09,
                        parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}],
                    },
                },
            }),
            // official cluster
            m.battery(),
            m.onOff({
                powerOnBehavior: false,
                skipDuplicateTransaction: true,
                configureReporting: false,
                // homeassistant: {type: "valve"},
                // needs https://github.com/Koenkk/zigbee2mqtt/pull/32367
            }),
            m.bindCluster({cluster: "genPollCtrl", clusterType: "input"}),
            sonoffExtend.swvznGenTimeCompatResponse(),

            // private attributes & commands
            m.binary<"customClusterEwelink", SonoffSwvzn>({
                name: "child_lock",
                cluster: "customClusterEwelink",
                attribute: "childLock",
                description: "Enables/disables physical input on the device",
                valueOn: ["LOCK", 0x01],
                valueOff: ["UNLOCK", 0x00],
                entityCategory: "config",
            }),
            sonoffExtend.manualDefaultSettings(false),
            sonoffExtend.irrigationPlanSettingsAndReport(false),
            sonoffExtend.irrigationPlanRemove(),
            sonoffExtend.irrigationScheduleStatus(false),
            sonoffExtend.rainDelay(),
            sonoffExtend.rainDelayEndDatetime(),
            sonoffExtend.seasonalWateringAdjustment(),
            m.numeric<"customClusterEwelink", SonoffSwvzn>({
                name: "real_time_irrigation_duration",
                cluster: "customClusterEwelink",
                attribute: "realTimeIrrigationDuration",
                description: "Real-time irrigation duration",
                access: "STATE_GET",
                unit: "min",
                fzConvert: bigEndianNumericFzConvert("real_time_irrigation_duration", "realTimeIrrigationDuration"),
            }),
            m.numeric<"customClusterEwelink", SonoffSwvzn>({
                name: "hour_irrigation_duration",
                cluster: "customClusterEwelink",
                attribute: "hourIrrigationDuration",
                description: "Hourly irrigation duration",
                access: "STATE_GET",
                unit: "min",
            }),
            sonoffExtend.readSWVZFRecord(false),
        ],
        ota: {
            // imageType is duplicated with MINI-ZBRBS, so modelId is added to prevent OTA firmware error detection
            modelId: "SWV-ZFE",
        },
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            if (endpoint) {
                try {
                    await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff"]);
                } catch (error) {
                    logger.warning(`SWV-ZN genOnOff bind/reporting failed, continuing without reporting: ${error}`, NS);
                }

                await endpoint.read("genOnOff", ["onOff"]).catch((error) => {
                    logger.warning(`SWV-ZN read genOnOff.onOff failed: ${error}`, NS);
                });
            }
        },
    },
    {
        zigbeeModel: ["SNZB-02B", "SNZT-02B"],
        whiteLabel: [{model: "SNZT-02B", vendor: "SONOFF", fingerprint: [{modelID: "SNZT-02B"}]}],
        model: "SNZB-02B",
        vendor: "SONOFF",
        description: "Temperature and humidity sensor",
        extend: [
            m.deviceAddCustomCluster("customClusterEwelink", {
                name: "customClusterEwelink",
                ID: 0xfc11,
                attributes: {
                    temperatureCalibration: {name: "temperatureCalibration", ID: 0x2003, type: Zcl.DataType.INT16, write: true},
                    humidityCalibration: {name: "humidityCalibration", ID: 0x2004, type: Zcl.DataType.INT16, write: true},
                },
                commands: {},
                commandsResponse: {},
            }),
            // official cluster
            m.battery(),
            m.temperature({reporting: {min: 5, max: 3600, change: 20}}),
            m.humidity({valueMin: 0, valueMax: 100, reporting: {min: 5, max: 3600, change: 100}}),
            sonoffExtend.temperatureHumidityCalculatedValues(),
            m.bindCluster({cluster: "genPollCtrl", clusterType: "input"}),

            // attributes
            m.numeric<"customClusterEwelink", SonoffSnzb02b>({
                name: "temperature_calibration",
                cluster: "customClusterEwelink",
                attribute: "temperatureCalibration",
                entityCategory: "config",
                description:
                    "Offset to add/subtract to the reported temperature. Note: wake up the device by pressing the button on the top before changing this value.",
                valueMin: -50,
                valueMax: 50,
                scale: 100,
                valueStep: 0.1,
                unit: "°C",
            }),
            m.numeric<"customClusterEwelink", SonoffSnzb02b>({
                name: "humidity_calibration",
                cluster: "customClusterEwelink",
                attribute: "humidityCalibration",
                entityCategory: "config",
                description:
                    "Offset to add/subtract to the reported relative humidity. Note: wake up the device by pressing the button on the top before changing this value.",
                valueMin: -50,
                valueMax: 50,
                scale: 100,
                valueStep: 0.1,
                unit: "%",
            }),
        ],
        ota: true,
    },
    {
        zigbeeModel: ["SNZB-02M"],
        model: "SNZB-02M",
        vendor: "SONOFF",
        description: "Temperature and humidity sensor",
        extend: [
            m.deviceAddCustomCluster("customClusterEwelink", {
                name: "customClusterEwelink",
                ID: 0xfc11,
                attributes: {
                    temperatureCalibration: {name: "temperatureCalibration", ID: 0x2003, type: Zcl.DataType.INT16, write: true},
                    humidityCalibration: {name: "humidityCalibration", ID: 0x2004, type: Zcl.DataType.INT16, write: true},
                    pressureCalibration: {name: "pressureCalibration", ID: 0x2007, type: Zcl.DataType.INT16, write: true},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.deviceAddCustomCluster("msPressureMeasurement", {
                name: "msPressureMeasurement",
                ID: 0x0403,
                attributes: {
                    pressure: {name: "pressure", ID: 0x0004, type: Zcl.DataType.INT32},
                },
                commands: {},
                commandsResponse: {},
            }),
            // official cluster
            m.battery(),
            m.temperature({reporting: {min: 5, max: 3600, change: 20}}),
            m.humidity({valueMin: 0, valueMax: 100, reporting: {min: 5, max: 3600, change: 100}}),
            m.bindCluster({cluster: "genPollCtrl", clusterType: "input"}),
            // attributes
            m.numeric<"msPressureMeasurement", SonoffSnzb02mPressure>({
                name: "pressure",
                cluster: "msPressureMeasurement",
                attribute: "pressure",
                access: "STATE_GET",
                description: "Atmospheric pressure in hPa reported via manufacturer attribute 0x0004 (manuCode 0x1286).",
                unit: "hPa",
                scale: 100,
                precision: 2,
                reporting: {min: 5, max: 3600, change: 50},
            }),
            sonoffExtend.temperatureHumidityCalculatedValues(),
            m.numeric<"customClusterEwelink", SonoffSnzb02m>({
                name: "temperature_calibration",
                cluster: "customClusterEwelink",
                attribute: "temperatureCalibration",
                entityCategory: "config",
                description:
                    "Calibrated temperature target value (supports 0.1°C step). Note: wake up the device by pressing the button on the back before changing this value.",
                valueMin: -50,
                valueMax: 50,
                scale: 100,
                valueStep: 0.1,
                unit: "°C",
            }),
            m.numeric<"customClusterEwelink", SonoffSnzb02m>({
                name: "humidity_calibration",
                cluster: "customClusterEwelink",
                attribute: "humidityCalibration",
                entityCategory: "config",
                description:
                    "Calibrated relative humidity target value (supports 0.1% step). Note: wake up the device by pressing the button on the back before changing this value.",
                valueMin: -50,
                valueMax: 50,
                scale: 100,
                valueStep: 0.1,
                unit: "%",
            }),
            m.numeric<"customClusterEwelink", SonoffSnzb02m>({
                name: "pressure_calibration",
                cluster: "customClusterEwelink",
                attribute: "pressureCalibration",
                entityCategory: "config",
                description:
                    "Pressure compensation offset applied directly to pressure reading in hPa (positive adds, negative subtracts). Range: -400 to 400 hPa. " +
                    "Note: wake up the device by pressing the button on the back before changing this value.",
                valueMin: -200,
                valueMax: 200,
                valueStep: 0.1,
                scale: 100,
                unit: "hPa",
            }),
        ],
        ota: true,
    },
    {
        zigbeeModel: ["BASIC-ZB1GSP"],
        model: "BASIC-ZB1GSP",
        vendor: "SONOFF",
        description: "Zigbee smart plug with power monitoring",
        version: "0.0.1",
        extend: [
            m.deviceAddCustomCluster("customClusterEwelink", {
                name: "customClusterEwelink",
                ID: 0xfc11,
                attributes: {
                    networkLed: {name: "networkLed", ID: 0x0001, type: Zcl.DataType.BOOLEAN, write: true},
                    faultCode: {name: "faultCode", ID: 0x0010, type: Zcl.DataType.UINT32, max: 0xffffffff},
                    limitsOfThresholdValue: {name: "limitsOfThresholdValue", ID: 0x7003, type: Zcl.DataType.CHAR_STR, write: true},
                    acCurrentCurrentValue: {name: "acCurrentCurrentValue", ID: 0x7004, type: Zcl.DataType.UINT32, max: 0xffffffff},
                    acCurrentVoltageValue: {name: "acCurrentVoltageValue", ID: 0x7005, type: Zcl.DataType.UINT32, max: 0xffffffff},
                    acCurrentPowerValue: {name: "acCurrentPowerValue", ID: 0x7006, type: Zcl.DataType.UINT32, max: 0xffffffff},
                    outlet_control_protect: {name: "outlet_control_protect", ID: 0x7007, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    energyToday: {name: "energyToday", ID: 0x7009, type: Zcl.DataType.UINT32, max: 0xffffffff},
                    energyMonth: {name: "energyMonth", ID: 0x700a, type: Zcl.DataType.UINT32, max: 0xffffffff},
                    energyYesterday: {name: "energyYesterday", ID: 0x700b, type: Zcl.DataType.UINT32, max: 0xffffffff},
                    acCurrentMaxOverloadEnable: {name: "acCurrentMaxOverloadEnable", ID: 0x700c, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    acCurrentMaxOverload: {name: "acCurrentMaxOverload", ID: 0x700d, type: Zcl.DataType.UINT32, write: true, max: 0xffffffff},
                    acVoltageMaxOverloadEnable: {name: "acVoltageMaxOverloadEnable", ID: 0x700e, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    acVoltageMaxOverload: {name: "acVoltageMaxOverload", ID: 0x700f, type: Zcl.DataType.UINT32, write: true, max: 0xffffffff},
                    acPowerMaxOverloadEnable: {name: "acPowerMaxOverloadEnable", ID: 0x7010, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    acPowerMaxOverload: {name: "acPowerMaxOverload", ID: 0x7011, type: Zcl.DataType.UINT32, write: true, max: 0xffffffff},
                    totalEnergyConsumption: {name: "totalEnergyConsumption", ID: 0x701e, type: Zcl.DataType.UINT32, max: 0xffffffff},
                    outputEnergyToday: {name: "outputEnergyToday", ID: 0x7018, type: Zcl.DataType.UINT32},
                    outputEnergyMonth: {name: "outputEnergyMonth", ID: 0x7019, type: Zcl.DataType.UINT32},
                    totalOutputEnergyConsumption: {name: "totalOutputEnergyConsumption", ID: 0x701f, type: Zcl.DataType.UINT32},
                },
                commands: {
                    protocolData: {name: "protocolData", ID: 0x01, parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}]},
                    clearHistory: {
                        name: "clearHistory",
                        ID: 0x0c,
                        parameters: [
                            {name: "deviceType", type: Zcl.DataType.UINT8},
                            {name: "deviceLength", type: Zcl.DataType.UINT8},
                            {name: "eventType", type: Zcl.DataType.UINT8},
                        ],
                    },
                    readRecord: {name: "readRecord", ID: 0x02, parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}]},
                    readElectricityRecords: {
                        name: "readElectricityRecords",
                        ID: 0x0d,
                        parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}],
                    },
                },
                commandsResponse: {
                    readRecordResp: {
                        name: "readRecordResp",
                        ID: 0x0d,
                        parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}],
                    },
                },
            }),
            m.onOff({
                powerOnBehavior: true,
                skipDuplicateTransaction: true,
                configureReporting: false,
            }),
            sonoffExtend.inchingControlSet(),
            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "network_indicator",
                cluster: "customClusterEwelink",
                attribute: "networkLed",
                description: "Network indicator settings, turn off/on the blue online status network indicator.",
                entityCategory: "config",
                valueOff: [false, 0],
                valueOn: [true, 1],
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "power",
                cluster: "customClusterEwelink",
                attribute: "acCurrentPowerValue",
                description: "Active power",
                unit: "W",
                access: "STATE_GET",
                reporting: {min: "10_SECONDS", max: "MAX", change: 0},
                fzConvert: (model, msg, publish, options, meta) => {
                    if ("acCurrentPowerValue" in msg.data) {
                        return {power: signedInt32MilliToValue(msg.data.acCurrentPowerValue)};
                    }
                },
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "current",
                cluster: "customClusterEwelink",
                attribute: "acCurrentCurrentValue",
                description: "Current",
                unit: "A",
                access: "STATE_GET",
                // https://github.com/Koenkk/zigbee2mqtt/issues/28470#issuecomment-3369116710
                reporting: {min: "10_SECONDS", max: "MAX", change: 2},
                fzConvert: (model, msg, publish, options, meta) => {
                    // Device keeps reporting a acCurrentCurrentValue after turning OFF.
                    // Make sure power = 0 when turned OFF
                    // https://github.com/Koenkk/zigbee2mqtt/issues/28470
                    if ("acCurrentCurrentValue" in msg.data) {
                        const current = meta.state?.state === "ON" ? msg.data.acCurrentCurrentValue / 1000 : 0;
                        return {current, ac_current_current_value: current};
                    }
                },
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "voltage",
                cluster: "customClusterEwelink",
                attribute: "acCurrentVoltageValue",
                description: "Voltage",
                unit: "V",
                access: "STATE_GET",
                scale: 1000,
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "energy_today",
                label: "Energy today",
                homeassistant: {name: "Energy today"},
                cluster: "customClusterEwelink",
                attribute: "energyToday",
                description: "Electricity consumption for the day",
                unit: "kWh",
                scale: 1000,
                access: "STATE_GET",
            }),
            withConditionalExpose(
                m.numeric<"customClusterEwelink", SonoffEwelink>({
                    name: "output_energy_today",
                    label: "Export energy today",
                    homeassistant: {name: "Export energy today"},
                    cluster: "customClusterEwelink",
                    attribute: "outputEnergyToday",
                    description: "Energy fed back today through the plug.",
                    unit: "kWh",
                    scale: 1000,
                    access: "STATE_GET",
                }),
                featureGates.basiczb1gsp_support_output_energy,
            ),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "energy_month",
                label: "Energy this month",
                homeassistant: {name: "Energy this month"},
                cluster: "customClusterEwelink",
                attribute: "energyMonth",
                description: "Electricity consumption for the month",
                unit: "kWh",
                scale: 1000,
                access: "STATE_GET",
            }),
            withConditionalExpose(
                m.numeric<"customClusterEwelink", SonoffEwelink>({
                    name: "output_energy_month",
                    label: "Export energy this month",
                    homeassistant: {name: "Export energy this month"},
                    cluster: "customClusterEwelink",
                    attribute: "outputEnergyMonth",
                    description: "Energy fed back this month through the plug.",
                    unit: "kWh",
                    scale: 1000,
                    access: "STATE_GET",
                }),
                featureGates.basiczb1gsp_support_output_energy,
            ),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "energy_yesterday",
                homeassistant: {name: "Energy yesterday", stateClass: null},
                cluster: "customClusterEwelink",
                attribute: "energyYesterday",
                description: "Electricity consumption for the yesterday",
                unit: "kWh",
                scale: 1000,
                access: "STATE_GET",
            }),
            m.numeric<"customClusterEwelink", SonoffBasicZB1GSP>({
                name: "total_energy",
                label: "Total energy",
                homeassistant: {name: "Total energy"},
                cluster: "customClusterEwelink",
                attribute: "totalEnergyConsumption",
                description: "Total energy used since the device started.",
                unit: "kWh",
                scale: 1000,
                access: "STATE_GET",
            }),
            withConditionalExpose(
                m.numeric<"customClusterEwelink", SonoffEwelink>({
                    name: "total_output_energy",
                    label: "Total export energy",
                    homeassistant: {name: "Total export energy"},
                    cluster: "customClusterEwelink",
                    attribute: "totalOutputEnergyConsumption",
                    description: "Total energy fed back through the plug.",
                    unit: "kWh",
                    scale: 1000,
                    access: "STATE_GET",
                }),
                featureGates.basiczb1gsp_support_output_energy,
            ),
            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "outlet_control_protect",
                cluster: "customClusterEwelink",
                attribute: "outlet_control_protect",
                description: "Outlet overload protection Settings",
                valueOff: [false, 0],
                valueOn: [true, 1],
                entityCategory: "config",
            }),
            m.binary<"customClusterEwelink", SonoffBasicZB1GSP>({
                name: "ac_current_max_overload_enable",
                cluster: "customClusterEwelink",
                attribute: "acCurrentMaxOverloadEnable",
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                description: "AC current overload protection enable",
                access: "ALL",
                entityCategory: "config",
            }),
            m.numeric<"customClusterEwelink", SonoffBasicZB1GSP>({
                name: "ac_current_max_overload",
                cluster: "customClusterEwelink",
                attribute: "acCurrentMaxOverload",
                description: "AC current overload threshold",
                unit: "A",
                scale: 1000,
                valueMin: 0.1,
                valueMax: 32,
                valueStep: 0.1,
                access: "ALL",
                entityCategory: "config",
            }),
            m.binary<"customClusterEwelink", SonoffBasicZB1GSP>({
                name: "ac_voltage_max_overload_enable",
                cluster: "customClusterEwelink",
                attribute: "acVoltageMaxOverloadEnable",
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                description: "AC voltage overload protection enable",
                access: "ALL",
                entityCategory: "config",
            }),
            m.numeric<"customClusterEwelink", SonoffBasicZB1GSP>({
                name: "ac_voltage_max_overload",
                cluster: "customClusterEwelink",
                attribute: "acVoltageMaxOverload",
                description: "AC voltage overload threshold (runtime validated by detected supply band)",
                unit: "V",
                scale: 1000,
                valueMin: 85,
                valueMax: 277,
                valueStep: 1,
                access: "ALL",
                entityCategory: "config",
            }),
            m.binary<"customClusterEwelink", SonoffBasicZB1GSP>({
                name: "ac_power_max_overload_enable",
                cluster: "customClusterEwelink",
                attribute: "acPowerMaxOverloadEnable",
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                description: "AC power overload protection enable",
                access: "ALL",
                entityCategory: "config",
            }),
            m.numeric<"customClusterEwelink", SonoffBasicZB1GSP>({
                name: "ac_power_max_overload",
                cluster: "customClusterEwelink",
                attribute: "acPowerMaxOverload",
                description: "AC power overload threshold (runtime validated by detected supply band)",
                unit: "W",
                scale: 1000,
                valueMin: 10,
                valueMax: 7680,
                valueStep: 1,
                access: "ALL",
                entityCategory: "config",
            }),
            withConditionalExpose(
                sonoffExtend.readConsumptionRecord("customClusterEwelink", "readRecord"),
                featureGates.basiczb1gsp_legacy_read_consumption,
            ),
            withConditionalExpose(sonoffExtend.readRecordWithMultiConsumption({withCost: false}), featureGates.basiczb1gsp_support_output_energy),
            sonoffExtend.clearConsumptionHistory(),
        ],
        ota: true,
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            const configureReadAttributes: (keyof SonoffEwelink["attributes"] | number)[] = [...basicZB1GSPConfigureReadAttributes];
            await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff", "customClusterEwelink", "seMetering"]);
            // onOff configReport is not supported on firmware >= 1.0.5, device reports proactively
            if (featureGates.basiczb1gsp_legacy_on_off_reporting(device)) {
                await reporting.onOff(endpoint, {min: 0, max: 65000, change: 1});
            }
            if (featureGates.basiczb1gsp_support_output_energy(device)) {
                configureReadAttributes.push("outputEnergyToday", "outputEnergyMonth", "totalOutputEnergyConsumption");
            }
            await endpoint.configureReporting<"customClusterEwelink", SonoffEwelink>("customClusterEwelink", [
                {attribute: "energyMonth", minimumReportInterval: 60, maximumReportInterval: 3600, reportableChange: 50},
                {attribute: "energyYesterday", minimumReportInterval: 60, maximumReportInterval: 3600, reportableChange: 50},
                {attribute: "energyToday", minimumReportInterval: 60, maximumReportInterval: 3600, reportableChange: 50},
                {attribute: "totalEnergyConsumption", minimumReportInterval: 60, maximumReportInterval: 3600, reportableChange: 50},
            ]);
            await readAttributesInBatches<"customClusterEwelink", SonoffEwelink>(
                "customClusterEwelink",
                configureReadAttributes,
                endpoint,
                defaultResponseOptions,
            );
            await endpoint.read("seMetering", ["multiplier", "divisor"]);
            await reporting.currentSummDelivered(endpoint);
        },
    },
    {
        zigbeeModel: ["SNZB-06P24"],
        model: "SNZB-06P24",
        vendor: "SONOFF",
        description: "Zigbee occupancy sensor with illuminance",
        extend: [
            m.deviceAddCustomCluster("customClusterEwelink", {
                name: "customClusterEwelink",
                ID: 0xfc11,
                attributes: {
                    occupancyZoneEnable: {name: "occupancyZoneEnable", ID: 0x2016, type: Zcl.DataType.BITMAP16, write: true},
                    illuminationCompensationOffset: {
                        name: "illuminationCompensationOffset",
                        ID: 0x2018,
                        type: Zcl.DataType.INT16,
                        write: true,
                        min: -1000,
                        max: 1000,
                    },
                    radarSensitivitySetting: {
                        name: "radarSensitivitySetting",
                        ID: 0x2021,
                        type: Zcl.DataType.INT8,
                        write: true,
                        min: -6,
                        max: 6,
                    },
                },
                commands: {
                    spatialLearning: {name: "spatialLearning", ID: 0x04, parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}]},
                },
                commandsResponse: {},
            }),
            // official cluster
            m.illuminance({reporting: false}),
            m.occupancy({reporting: false}),
            m.numeric({
                name: "pir_o_to_u_delay",
                label: "Occupancy timeout",
                cluster: "msOccupancySensing",
                attribute: "pirOToUDelay",
                description: "Occupied to Unoccupied Delay (30 s+ recommended to reduce missed detection.)",
                valueMin: 15,
                valueMax: 65535,
                unit: "s",
                entityCategory: "config",
            }),

            // private cluster
            sonoffExtend.occupancyZoneEnable(8, 0.5, true),
            m.numeric<"customClusterEwelink", SonoffSnzb06p24>({
                name: "illuminance_calibration",
                cluster: "customClusterEwelink",
                attribute: "illuminationCompensationOffset",
                description: "Illuminance compensation offset",
                valueMin: -1000,
                valueMax: 1000,
                unit: "lx",
                entityCategory: "config",
            }),
            m.numeric<"customClusterEwelink", SonoffSnzb06p24>({
                name: "radar_sensitivity",
                cluster: "customClusterEwelink",
                attribute: "radarSensitivitySetting",
                description: "Radar sensitivity level",
                valueMin: -6,
                valueMax: 6,
                valueStep: 1,
                entityCategory: "config",
                label: "Fine-tune Sensitivity",
            }),
            sonoffExtend.spatialLearning(),
        ],
        ota: true,
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            const bindClusters = ["genPowerCfg", "ssIasZone"];
            if (endpoint) {
                await reporting.bind(endpoint, coordinatorEndpoint, bindClusters);
                await endpoint.read("msOccupancySensing", ["pirOToUDelay"]);
                await endpoint.read<"customClusterEwelink", SonoffSnzb06p24>("customClusterEwelink", ["occupancyZoneEnable"]).catch((error) => {
                    logger.warning(`SNZB-06P24 configure: read occupancyZoneEnable failed, ${error}`, NS);
                });
            }
        },
    },
    {
        zigbeeModel: ["MINI-ZB1GSP"],
        model: "MINI-ZB1GSP",
        vendor: "SONOFF",
        description: "Zigbee smart switch with power monitoring",
        fromZigbee: [fzLocal.on_off_clear_electricity],
        extend: [
            m.deviceAddCustomCluster("customClusterEwelink", {
                name: "customClusterEwelink",
                ID: 0xfc11,
                attributes: {
                    networkLed: {name: "networkLed", ID: 0x0001, type: Zcl.DataType.BOOLEAN, write: true},
                    faultCode: {name: "faultCode", ID: 0x0010, type: Zcl.DataType.UINT32},
                    radioPower: {name: "radioPower", ID: 0x0012, type: Zcl.DataType.INT16, write: true},
                    delayedPowerOnState: {name: "delayedPowerOnState", ID: 0x0014, type: Zcl.DataType.BOOLEAN, write: true},
                    delayedPowerOnTime: {name: "delayedPowerOnTime", ID: 0x0015, type: Zcl.DataType.UINT16, write: true},
                    externalTriggerMode: {name: "externalTriggerMode", ID: 0x0016, type: Zcl.DataType.UINT8, write: true},
                    detachRelayMode2: {name: "detachRelayMode2", ID: 0x0019, type: Zcl.DataType.BITMAP8, write: true},
                    detachRelayActionEvent: {name: "detachRelayActionEvent", ID: 0x0028, type: Zcl.DataType.UINT8},
                    acCurrentCurrentValue: {name: "acCurrentCurrentValue", ID: 0x7004, type: Zcl.DataType.UINT32},
                    acCurrentVoltageValue: {name: "acCurrentVoltageValue", ID: 0x7005, type: Zcl.DataType.UINT32},
                    acCurrentPowerValue: {name: "acCurrentPowerValue", ID: 0x7006, type: Zcl.DataType.UINT32},
                    energyToday: {name: "energyToday", ID: 0x7009, type: Zcl.DataType.UINT32},
                    energyMonth: {name: "energyMonth", ID: 0x700a, type: Zcl.DataType.UINT32},
                    energyYesterday: {name: "energyYesterday", ID: 0x700b, type: Zcl.DataType.UINT32},
                    localFastSceneConfiguration: {name: "localFastSceneConfiguration", ID: 0x7016, type: Zcl.DataType.ARRAY, write: true},
                    outputEnergyToday: {name: "outputEnergyToday", ID: 0x7018, type: Zcl.DataType.UINT32},
                    outputEnergyMonth: {name: "outputEnergyMonth", ID: 0x7019, type: Zcl.DataType.UINT32},
                    dailyRunTime: {name: "dailyRunTime", ID: 0x701c, type: Zcl.DataType.UINT32},
                    totalRunTime: {name: "totalRunTime", ID: 0x701d, type: Zcl.DataType.UINT32},
                    totalEnergyConsumption: {name: "totalEnergyConsumption", ID: 0x701e, type: Zcl.DataType.UINT32},
                    totalOutputEnergyConsumption: {name: "totalOutputEnergyConsumption", ID: 0x701f, type: Zcl.DataType.UINT32},
                    voltageFrequency: {name: "voltageFrequency", ID: 0x7029, type: Zcl.DataType.UINT32},
                },
                commands: {
                    protocolData: {name: "protocolData", ID: 0x01, parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}]},
                },
                commandsResponse: {},
            }),
            m.onOff({
                powerOnBehavior: true,
                skipDuplicateTransaction: true,
                configureReporting: true,
            }),
            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "network_indicator",
                cluster: "customClusterEwelink",
                attribute: "networkLed",
                description: "Turn the blue network status indicator on or off.",
                entityCategory: "config",
                valueOff: [false, 0],
                valueOn: [true, 1],
            }),
            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "turbo_mode",
                cluster: "customClusterEwelink",
                attribute: "radioPower",
                description: "Boost Zigbee radio transmit power to improve range.",
                entityCategory: "config",
                valueOff: [false, 0x09],
                valueOn: [true, 0x14],
            }),
            sonoffExtend.inchingControlSet({}, 86399.5),
            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "delayed_power_on_state",
                cluster: "customClusterEwelink",
                attribute: "delayedPowerOnState",
                description: "Restore the plug output after the configured power-on delay.",
                entityCategory: "config",
                valueOff: [false, 0],
                valueOn: [true, 1],
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "delayed_power_on_time",
                cluster: "customClusterEwelink",
                attribute: "delayedPowerOnTime",
                description: "Delay before the plug output is restored after power returns.",
                entityCategory: "config",
                unit: "s",
                scale: 2,
                valueMin: 0.5,
                valueMax: 3599.5,
                valueStep: 0.5,
                fzConvert: delayedPowerOnTimeFzConvert(),
            }),
            sonoffExtend.externalSwitchTriggerMode(),
            sonoffExtend.detachRelayModeControl(1),
            sonoffExtend.detachRelayActionEvent(),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "power",
                cluster: "customClusterEwelink",
                attribute: "acCurrentPowerValue",
                description: "Power used by the connected load.",
                unit: "W",
                access: "STATE_GET",
                fzConvert: (model, msg, publish, options, meta) => {
                    if ("acCurrentPowerValue" in msg.data) {
                        return {power: signedInt32MilliToValue(msg.data.acCurrentPowerValue)};
                    }
                },
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "current",
                cluster: "customClusterEwelink",
                attribute: "acCurrentCurrentValue",
                description: "Current drawn by the connected load.",
                unit: "A",
                access: "STATE_GET",
                fzConvert: (model, msg, publish, options, meta) => {
                    if ("acCurrentCurrentValue" in msg.data) {
                        return {current: msg.data.acCurrentCurrentValue / 1000};
                    }
                },
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "voltage",
                cluster: "customClusterEwelink",
                attribute: "acCurrentVoltageValue",
                description: "Supply voltage measured by the plug.",
                unit: "V",
                scale: 1000,
                access: "STATE_GET",
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "frequency",
                label: "Frequency",
                cluster: "customClusterEwelink",
                attribute: "voltageFrequency",
                description: "Power frequency.",
                unit: "Hz",
                scale: 100,
                access: "STATE_GET",
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "today_runtime",
                label: "Today runtime",
                cluster: "customClusterEwelink",
                attribute: "dailyRunTime",
                description: "Accumulated runtime today.",
                unit: "h",
                scale: 3600,
                precision: 2,
                access: "STATE_GET",
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "lifetime",
                label: "Lifetime",
                cluster: "customClusterEwelink",
                attribute: "totalRunTime",
                description: "Total accumulated runtime.",
                unit: "h",
                scale: 3600,
                precision: 2,
                access: "STATE_GET",
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "energy_today",
                homeassistant: {name: "Energy today"},
                cluster: "customClusterEwelink",
                attribute: "energyToday",
                description: "Energy used today by the connected load.",
                unit: "kWh",
                scale: 1000,
                access: "STATE_GET",
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "output_energy_today",
                label: "Export energy today",
                homeassistant: {name: "Export energy today"},
                cluster: "customClusterEwelink",
                attribute: "outputEnergyToday",
                description: "Energy fed back today through the plug.",
                unit: "kWh",
                scale: 1000,
                access: "STATE_GET",
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "energy_month",
                label: "Energy this month",
                homeassistant: {name: "Energy this month"},
                cluster: "customClusterEwelink",
                attribute: "energyMonth",
                description: "Energy used this month by the connected load.",
                unit: "kWh",
                scale: 1000,
                access: "STATE_GET",
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "output_energy_month",
                label: "Export energy this month",
                homeassistant: {name: "Export energy this month"},
                cluster: "customClusterEwelink",
                attribute: "outputEnergyMonth",
                description: "Energy fed back this month through the plug.",
                unit: "kWh",
                scale: 1000,
                access: "STATE_GET",
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "total_energy",
                homeassistant: {name: "Total energy"},
                cluster: "customClusterEwelink",
                attribute: "totalEnergyConsumption",
                description: "Total energy used by the connected load.",
                unit: "kWh",
                scale: 1000,
                access: "STATE_GET",
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "total_output_energy",
                label: "Total export energy",
                homeassistant: {name: "Total export energy"},
                cluster: "customClusterEwelink",
                attribute: "totalOutputEnergyConsumption",
                description: "Total energy fed back through the plug.",
                unit: "kWh",
                scale: 1000,
                access: "STATE_GET",
            }),
            sonoffExtend.faultCodeMiniZb1gsp({hasSwitch: true}),
            sonoffExtend.localFastSceneConfiguration({hasSwitch: true}),
        ],
        ota: true,
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff", "customClusterEwelink"]);
            await endpoint.read<"customClusterEwelink", SonoffEwelink>("customClusterEwelink", ["faultCode"], defaultResponseOptions);
        },
    },
    {
        zigbeeModel: ["MINI-ZB1GP"],
        model: "MINI-ZB1GP",
        vendor: "SONOFF",
        description: "Zigbee smart power monitoring sensor",
        extend: [
            m.deviceAddCustomCluster("customClusterEwelink", {
                name: "customClusterEwelink",
                ID: 0xfc11,
                attributes: {
                    networkLed: {name: "networkLed", ID: 0x0001, type: Zcl.DataType.BOOLEAN, write: true},
                    faultCode: {name: "faultCode", ID: 0x0010, type: Zcl.DataType.UINT32},
                    radioPower: {name: "radioPower", ID: 0x0012, type: Zcl.DataType.INT16, write: true},
                    acCurrentCurrentValue: {name: "acCurrentCurrentValue", ID: 0x7004, type: Zcl.DataType.UINT32},
                    acCurrentVoltageValue: {name: "acCurrentVoltageValue", ID: 0x7005, type: Zcl.DataType.UINT32},
                    acCurrentPowerValue: {name: "acCurrentPowerValue", ID: 0x7006, type: Zcl.DataType.UINT32},
                    energyToday: {name: "energyToday", ID: 0x7009, type: Zcl.DataType.UINT32},
                    energyMonth: {name: "energyMonth", ID: 0x700a, type: Zcl.DataType.UINT32},
                    energyYesterday: {name: "energyYesterday", ID: 0x700b, type: Zcl.DataType.UINT32},
                    outputEnergyToday: {name: "outputEnergyToday", ID: 0x7018, type: Zcl.DataType.UINT32},
                    outputEnergyMonth: {name: "outputEnergyMonth", ID: 0x7019, type: Zcl.DataType.UINT32},
                    totalEnergyConsumption: {name: "totalEnergyConsumption", ID: 0x701e, type: Zcl.DataType.UINT32},
                    totalOutputEnergyConsumption: {name: "totalOutputEnergyConsumption", ID: 0x701f, type: Zcl.DataType.UINT32},
                },
                commands: {},
                commandsResponse: {},
            }),
            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "network_indicator",
                cluster: "customClusterEwelink",
                attribute: "networkLed",
                description: "Turn the blue network status indicator on or off.",
                entityCategory: "config",
                valueOff: [false, 0],
                valueOn: [true, 1],
            }),
            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "turbo_mode",
                cluster: "customClusterEwelink",
                attribute: "radioPower",
                description: "Boost Zigbee radio transmit power to improve range.",
                entityCategory: "config",
                valueOff: [false, 0x09],
                valueOn: [true, 0x14],
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "power",
                cluster: "customClusterEwelink",
                attribute: "acCurrentPowerValue",
                description: "Power used by the connected load.",
                unit: "W",
                access: "STATE_GET",
                fzConvert: (model, msg, publish, options, meta) => {
                    if ("acCurrentPowerValue" in msg.data) {
                        return {power: signedInt32MilliToValue(msg.data.acCurrentPowerValue)};
                    }
                },
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "current",
                cluster: "customClusterEwelink",
                attribute: "acCurrentCurrentValue",
                description: "Current drawn by the connected load.",
                unit: "A",
                access: "STATE_GET",
                fzConvert: (model, msg, publish, options, meta) => {
                    if ("acCurrentCurrentValue" in msg.data) {
                        return {current: msg.data.acCurrentCurrentValue / 1000};
                    }
                },
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "voltage",
                cluster: "customClusterEwelink",
                attribute: "acCurrentVoltageValue",
                description: "Supply voltage measured by the plug.",
                unit: "V",
                scale: 1000,
                access: "STATE_GET",
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "energy_today",
                homeassistant: {name: "Energy today"},
                cluster: "customClusterEwelink",
                attribute: "energyToday",
                description: "Energy used today by the connected load.",
                unit: "kWh",
                scale: 1000,
                access: "STATE_GET",
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "output_energy_today",
                label: "Export energy today",
                homeassistant: {name: "Export energy today"},
                cluster: "customClusterEwelink",
                attribute: "outputEnergyToday",
                description: "Energy fed back today through the plug.",
                unit: "kWh",
                scale: 1000,
                access: "STATE_GET",
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "energy_month",
                label: "Energy this month",
                homeassistant: {name: "Energy this month"},
                cluster: "customClusterEwelink",
                attribute: "energyMonth",
                description: "Energy used this month by the connected load.",
                unit: "kWh",
                scale: 1000,
                access: "STATE_GET",
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "output_energy_month",
                label: "Export energy this month",
                homeassistant: {name: "Export energy this month"},
                cluster: "customClusterEwelink",
                attribute: "outputEnergyMonth",
                description: "Energy fed back this month through the plug.",
                unit: "kWh",
                scale: 1000,
                access: "STATE_GET",
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "total_energy",
                label: "Total energy",
                homeassistant: {name: "Total energy"},
                cluster: "customClusterEwelink",
                attribute: "totalEnergyConsumption",
                description: "Total energy used by the connected load.",
                unit: "kWh",
                scale: 1000,
                access: "STATE_GET",
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "total_output_energy",
                label: "Total export energy",
                homeassistant: {name: "Total export energy"},
                cluster: "customClusterEwelink",
                attribute: "totalOutputEnergyConsumption",
                description: "Total energy fed back through the plug.",
                unit: "kWh",
                scale: 1000,
                access: "STATE_GET",
            }),
            sonoffExtend.faultCodeMiniZb1gsp({hasSwitch: false}),
            sonoffExtend.localFastSceneConfiguration({hasSwitch: false}),
        ],
        ota: true,
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff", "customClusterEwelink"]);
            await endpoint.read<"customClusterEwelink", SonoffEwelink>("customClusterEwelink", ["faultCode"], defaultResponseOptions);
        },
    },
    {
        zigbeeModel: ["SNZB-09P"],
        model: "SNZB-09P",
        vendor: "SONOFF",
        description: "Siren",
        extend: [
            m.deviceAddCustomCluster("customClusterEwelink", {
                name: "customClusterEwelink",
                ID: 0xfc11,
                attributes: {
                    powerSupplyMode: {name: "powerSupplyMode", ID: 0x0024, type: Zcl.DataType.ENUM8},
                    alarmSoundEnable: {name: "alarmSoundEnable", ID: 0x2026, type: Zcl.DataType.BOOLEAN, write: true},
                    alarmLightEnable: {name: "alarmLightEnable", ID: 0x2022, type: Zcl.DataType.BOOLEAN, write: true},
                    alarmSoundType: {name: "alarmSoundType", ID: 0x2023, type: Zcl.DataType.ENUM8, write: true},
                    alarmVolumeLevel: {name: "alarmVolumeLevel", ID: 0x2024, type: Zcl.DataType.ENUM8, write: true},
                    alarmDuration: {name: "alarmDuration", ID: 0x2025, type: Zcl.DataType.UINT16, write: true},
                    alarmStatus: {name: "alarmStatus", ID: 0x202e, type: Zcl.DataType.UINT8},
                    spilt: {name: "spilt", ID: 0x2000, type: Zcl.DataType.UINT8, write: true},
                },
                commands: {
                    alertCommand: {name: "alertCommand", ID: 0x0f, parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}]},
                },
                commandsResponse: {},
            }),
            // Reading alarmStatus needs the custom cluster registered on the device, which only happens once
            // `m.deviceAddCustomCluster` above has run its own hooks. Extend hooks run in array order, so keep
            // this entry after it.
            {
                onEvent: [
                    async (event) => {
                        // Attempt to read the current alarm status on gateway startup, device rejoin and device announce.
                        if (
                            event.type !== "start" &&
                            event.type !== "deviceJoined" &&
                            event.type !== "deviceAnnounce" &&
                            event.type !== "deviceInterview"
                        ) {
                            return;
                        }

                        // alarmStatus (0x202e) only exists from firmware 1.1.9; unknown firmware counts as unsupported.
                        if (!featureGates.snzb09p_support_alarm_status(event.data.device)) {
                            return;
                        }

                        const endpoint = event.data.device.getEndpoint(1);
                        try {
                            await endpoint.read<"customClusterEwelink", SonoffSnzb09p>("customClusterEwelink", ["alarmStatus"], manufacturerOptions);
                        } catch (error) {
                            // Battery-powered device may be sleeping; swallow the error to avoid crashing the event chain,
                            // but log it so a failed sync is traceable. The next device event will retry naturally.
                            logger.warning(`Failed to read alarmStatus of '${event.data.device.ieeeAddr}' on '${event.type}' (${error})`, NS);
                        }
                    },
                ],
                isModernExtend: true,
            },
            sonoffExtend.powerSupplyModeWithChangeBatteryState(),
            sonoffExtend.batteryWithPowerSupplyMode(),
            m.binary<"customClusterEwelink", SonoffSnzb09p>({
                name: "alarm_sound_enable",
                cluster: "customClusterEwelink",
                attribute: "alarmSoundEnable",
                entityCategory: "config",
                zigbeeCommandOptions: manufacturerOptions,
                description: "Enable or disable the alarm sound.",
                valueOn: ["ON", 0x01],
                valueOff: ["OFF", 0x00],
            }),
            m.binary<"customClusterEwelink", SonoffSnzb09p>({
                name: "alarm_light_enable",
                cluster: "customClusterEwelink",
                attribute: "alarmLightEnable",
                entityCategory: "config",
                zigbeeCommandOptions: manufacturerOptions,
                description: "Enable or disable the alarm light.",
                valueOn: ["ON", 0x01],
                valueOff: ["OFF", 0x00],
            }),
            m.binary<"customClusterEwelink", SonoffSnzb09p>({
                name: "tamper",
                cluster: "customClusterEwelink",
                attribute: "spilt",
                entityCategory: "diagnostic",
                access: "STATE_GET",
                zigbeeCommandOptions: manufacturerOptions,
                description: "Tamper-proof status",
                valueOn: [true, 0x01],
                valueOff: [false, 0x00],
            }),
            withConditionalEnumValues(
                m.enumLookup<"customClusterEwelink", SonoffSnzb09p>({
                    name: "alarm_sound_type",
                    lookup: {...snzb09pAlarmSoundTypeBaseLookup, ...snzb09pAlarmSoundTypeChimeLookup},
                    cluster: "customClusterEwelink",
                    attribute: "alarmSoundType",
                    entityCategory: "config",
                    description: "Select the alarm sound preset.",
                }),
                Object.keys(snzb09pAlarmSoundTypeChimeLookup),
                featureGates.snzb09p_support_chime,
            ),
            m.enumLookup<"customClusterEwelink", SonoffSnzb09p>({
                name: "alarm_volume_level",
                lookup: {low: 0x00, medium: 0x01, high: 0x02, max: 0x03},
                cluster: "customClusterEwelink",
                attribute: "alarmVolumeLevel",
                entityCategory: "config",
                description: "Set the alarm sound volume level.",
            }),
            m.numeric<"customClusterEwelink", SonoffSnzb09p>({
                name: "alarm_duration",
                cluster: "customClusterEwelink",
                attribute: "alarmDuration",
                entityCategory: "config",
                description: "Alarm duration in seconds.",
                valueMin: 1,
                valueMax: 900,
                unit: "s",
            }),
        ],
        ota: true,
        fromZigbee: [fzLocal.snzb_09p_alert, fzLocal.snzb_09p_alarm_status],
        toZigbee: [tzLocal.snzb_09p_alert],
        exposes: [
            e
                .binary("siren_on", ea.SET, "ON", "OFF")
                .withLabel("Siren on")
                .withDescription("using the configured sound, light, volume, and duration."),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["customClusterEwelink"]);
            await endpoint.read<"customClusterEwelink", SonoffSnzb09p>("customClusterEwelink", ["spilt"], manufacturerOptions);
        },
    },
    {
        zigbeeModel: ["SNZB-03PR2"],
        model: "SNZB-03PR2",
        vendor: "SONOFF",
        description: "Zigbee PIR sensor",
        extend: [
            m.deviceAddCustomCluster("customClusterEwelink", {
                name: "customClusterEwelink",
                ID: 0xfc11,
                attributes: {
                    illuminationCompensationOffset: {
                        name: "illuminationCompensationOffset",
                        ID: 0x2018,
                        type: Zcl.DataType.INT16,
                        write: true,
                    },
                },
                commands: {},
                commandsResponse: {},
            }),
            m.occupancy({reporting: false}),
            m.illuminance({reporting: false}),
            m.battery({
                percentage: true,
                voltage: false,
            }),
            m.numeric({
                name: "pir_occupied_to_unoccupied_delay",
                cluster: "msOccupancySensing",
                attribute: {ID: 0x0010, type: Zcl.DataType.UINT16},
                description: "Detection Duration",
                valueMin: 5,
                valueMax: 60,
                unit: "s",
                access: "ALL",
                entityCategory: "config",
                label: "Detection Duration",
                fzConvert: (model, msg) => {
                    const data = msg.data as Record<string, unknown>;
                    // This device is not fully spec-compliant and may report this value via raw attribute keys.
                    const candidates = [data.pirOToUDelay, data["16"], data["15360"]];
                    const value = candidates.find((candidate) => typeof candidate === "number");
                    if (typeof value === "number") {
                        return {pir_occupied_to_unoccupied_delay: value};
                    }
                },
            }),
            m.numeric<"customClusterEwelink", SonoffSnzb03pr2>({
                name: "illumination_compensation_offset",
                cluster: "customClusterEwelink",
                attribute: "illuminationCompensationOffset",
                description: "Light intensity calibration offset",
                label: "Illumination calibration",
                valueMin: -1000,
                valueMax: 1000,
                unit: "lx",
                entityCategory: "config",
                access: "ALL",
            }),
        ],
        ota: true,
    },
    {
        zigbeeModel: ["MINI-ZB1GS"],
        model: "MINI-ZB1GS",
        vendor: "SONOFF",
        description: "Zigbee smart switch",
        fromZigbee: [fz.on_off],
        extend: [
            m.deviceAddCustomCluster("customClusterEwelink", {
                name: "customClusterEwelink",
                ID: 0xfc11,
                attributes: {
                    networkLed: {name: "networkLed", ID: 0x0001, type: Zcl.DataType.BOOLEAN, write: true},
                    faultCode: {name: "faultCode", ID: 0x0010, type: Zcl.DataType.UINT32},
                    radioPower: {name: "radioPower", ID: 0x0012, type: Zcl.DataType.INT16, write: true},
                    delayedPowerOnState: {name: "delayedPowerOnState", ID: 0x0014, type: Zcl.DataType.BOOLEAN, write: true},
                    delayedPowerOnTime: {name: "delayedPowerOnTime", ID: 0x0015, type: Zcl.DataType.UINT16, write: true},
                    externalTriggerMode: {name: "externalTriggerMode", ID: 0x0016, type: Zcl.DataType.UINT8, write: true},
                    detachRelayMode2: {name: "detachRelayMode2", ID: 0x0019, type: Zcl.DataType.BITMAP8, write: true},
                    detachRelayActionEvent: {name: "detachRelayActionEvent", ID: 0x0028, type: Zcl.DataType.UINT8},
                },
                commands: {
                    protocolData: {name: "protocolData", ID: 0x01, parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}]},
                },
                commandsResponse: {},
            }),
            m.onOff({
                powerOnBehavior: true,
                skipDuplicateTransaction: true,
                configureReporting: true,
            }),
            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "network_indicator",
                cluster: "customClusterEwelink",
                attribute: "networkLed",
                description: "Turn the blue network status indicator on or off.",
                entityCategory: "config",
                valueOff: [false, 0],
                valueOn: [true, 1],
            }),
            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "turbo_mode",
                cluster: "customClusterEwelink",
                attribute: "radioPower",
                description: "Boost Zigbee radio transmit power to improve range.",
                entityCategory: "config",
                valueOff: [false, 0x09],
                valueOn: [true, 0x14],
            }),
            sonoffExtend.inchingControlSet({}, 86399.5),
            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "delayed_power_on_state",
                cluster: "customClusterEwelink",
                attribute: "delayedPowerOnState",
                description: "Restore the plug output after the configured power-on delay.",
                entityCategory: "config",
                valueOff: [false, 0],
                valueOn: [true, 1],
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "delayed_power_on_time",
                cluster: "customClusterEwelink",
                attribute: "delayedPowerOnTime",
                description: "Delay before the plug output is restored after power returns.",
                entityCategory: "config",
                unit: "s",
                scale: 2,
                valueMin: 0.5,
                valueMax: 3599.5,
                valueStep: 0.5,
                fzConvert: delayedPowerOnTimeFzConvert(),
            }),
            sonoffExtend.externalSwitchTriggerMode(),
            sonoffExtend.detachRelayModeControl(1),
            sonoffExtend.detachRelayActionEvent(),
            sonoffExtend.faultCodeMiniZb1gs(),
        ],
        ota: true,
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff", "customClusterEwelink"]);
            await endpoint.read<"customClusterEwelink", SonoffEwelink>("customClusterEwelink", ["faultCode"], defaultResponseOptions);
        },
    },
    {
        zigbeeModel: ["SNZB-02UL"],
        model: "SNZB-02UL",
        vendor: "SONOFF",
        description: "E-ink screen temperature and humidity sensor",
        extend: [
            m.deviceAddCustomCluster("customClusterEwelink", {
                name: "customClusterEwelink",
                ID: 0xfc11,
                attributes: {
                    comfortTemperatureMax: {name: "comfortTemperatureMax", ID: 0x0003, type: Zcl.DataType.INT16, write: true},
                    comfortTemperatureMin: {name: "comfortTemperatureMin", ID: 0x0004, type: Zcl.DataType.INT16, write: true},
                    comfortHumidityMin: {name: "comfortHumidityMin", ID: 0x0005, type: Zcl.DataType.UINT16, write: true},
                    comfortHumidityMax: {name: "comfortHumidityMax", ID: 0x0006, type: Zcl.DataType.UINT16, write: true},
                    temperatureUnits: {name: "temperatureUnits", ID: 0x0007, type: Zcl.DataType.UINT16, write: true},
                    temperatureCalibration: {name: "temperatureCalibration", ID: 0x2003, type: Zcl.DataType.INT16, write: true},
                    humidityCalibration: {name: "humidityCalibration", ID: 0x2004, type: Zcl.DataType.INT16, write: true},
                    remoteSensorData: {name: "remoteSensorData", ID: 0x601e, type: Zcl.DataType.ARRAY, write: true},
                    longitude: {name: "longitude", ID: 0x5016, type: Zcl.DataType.INT32, write: true, min: -2147483648},
                    latitude: {name: "latitude", ID: 0x5017, type: Zcl.DataType.INT32, write: true, min: -2147483648},
                },
                commands: {
                    getCurrentWeatherInfo: {
                        name: "getCurrentWeatherInfo",
                        ID: 0x14,
                        parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}],
                    },
                },
                commandsResponse: {
                    getCurrentWeatherInfoReply: {
                        name: "getCurrentWeatherInfoReply",
                        ID: 0x14,
                        parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}],
                    },
                },
            }),
            m.battery({voltage: true, voltageReporting: true}),
            m.temperature({reporting: {min: 5, max: 1800, change: 20}}),
            m.humidity({reporting: {min: 5, max: 1800, change: 100}}),
            sonoffExtend.temperatureHumidityCalculatedValues(),
            sonoffExtend.remoteSensorData(),
            sonoffExtend.getCurrentWeatherInfo02UL(),
            m.bindCluster({cluster: "genPollCtrl", clusterType: "input"}),
            m.numeric<"customClusterEwelink", SonoffSnzb02ul>({
                name: "comfort_temperature_min",
                homeassistant: {name: "Comfort temperature min"},
                cluster: "customClusterEwelink",
                attribute: "comfortTemperatureMin",
                entityCategory: "config",
                description:
                    "Minimum temperature that is considered comfortable. The device will display a snowflake icon❄ when the temperature is lower than this value. Note: wake up the device by pressing the button on the back before changing this value.",
                valueMin: 0,
                valueMax: 50,
                scale: 100,
                valueStep: 0.1,
                unit: "°C",
            }),
            m.numeric<"customClusterEwelink", SonoffSnzb02ul>({
                name: "comfort_temperature_max",
                homeassistant: {name: "Comfort temperature max"},
                cluster: "customClusterEwelink",
                attribute: "comfortTemperatureMax",
                entityCategory: "config",
                description:
                    "Maximum temperature that is considered comfortable. The device will display a flame icon🔥 when the temperature is higher than this value. Note: wake up the device by pressing the button on the back before changing this value.",
                valueMin: 0,
                valueMax: 50,
                scale: 100,
                valueStep: 0.1,
                unit: "°C",
            }),
            m.enumLookup<"customClusterEwelink", SonoffSnzb02ul>({
                name: "temperature_units",
                lookup: {celsius: 0, fahrenheit: 1},
                cluster: "customClusterEwelink",
                attribute: "temperatureUnits",
                entityCategory: "config",
                description:
                    "The unit of the temperature displayed on the device screen. Note: wake up the device by pressing the button on the back before changing this value.",
            }),
            m.numeric<"customClusterEwelink", SonoffSnzb02ul>({
                name: "comfort_humidity_min",
                cluster: "customClusterEwelink",
                attribute: "comfortHumidityMin",
                entityCategory: "config",
                description:
                    "Minimum humidity that is considered comfortable. The device will display an empty droplet icon💧 when the humidity is lower than this value. Note: wake up the device by pressing the button on the back before changing this value.",
                valueMin: 5,
                valueMax: 95,
                scale: 100,
                valueStep: 0.1,
                unit: "%",
            }),
            m.numeric<"customClusterEwelink", SonoffSnzb02ul>({
                name: "comfort_humidity_max",
                cluster: "customClusterEwelink",
                attribute: "comfortHumidityMax",
                entityCategory: "config",
                description:
                    "Maximum humidity that is considered comfortable. The device will display a half‑filled droplet icon💧 when the humidity is higher than this value. Note: wake up the device by pressing the button on the back before changing this value.",
                valueMin: 5,
                valueMax: 95,
                scale: 100,
                valueStep: 0.1,
                unit: "%",
            }),
            m.numeric<"customClusterEwelink", SonoffSnzb02ul>({
                name: "temperature_calibration",
                cluster: "customClusterEwelink",
                attribute: "temperatureCalibration",
                entityCategory: "config",
                description:
                    "Calibrated temperature target value (supports 0.1°C step). Note: wake up the device by pressing the button on the back before changing this value.",
                valueMin: -50,
                valueMax: 50,
                scale: 100,
                valueStep: 0.1,
                unit: "°C",
            }),
            m.numeric<"customClusterEwelink", SonoffSnzb02ul>({
                name: "humidity_calibration",
                cluster: "customClusterEwelink",
                attribute: "humidityCalibration",
                entityCategory: "config",
                description:
                    "Calibrated relative humidity target value (supports 0.1% step). Note: wake up the device by pressing the button on the back before changing this value.",
                valueMin: -50,
                valueMax: 50,
                scale: 100,
                valueStep: 0.1,
                unit: "%",
            }),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            if (!endpoint) {
                throw new Error("Endpoint 1 not found");
            }
            await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff"]);
        },
        ota: true,
    },
    {
        zigbeeModel: ["S61SZBTPB"],
        model: "S61SZBTPB",
        vendor: "SONOFF",
        description: "Zigbee smart plug with power monitoring",
        extend: [
            m.deviceAddCustomCluster("customClusterEwelink", {
                name: "customClusterEwelink",
                ID: 0xfc11,
                attributes: {
                    networkLed: {name: "networkLed", ID: 0x0001, type: Zcl.DataType.BOOLEAN, write: true},
                    faultCode: {name: "faultCode", ID: 0x0010, type: Zcl.DataType.UINT32, max: 0xffffffff},
                    limitsOfThresholdValue: {name: "limitsOfThresholdValue", ID: 0x7003, type: Zcl.DataType.CHAR_STR, write: true},
                    acCurrentCurrentValue: {name: "acCurrentCurrentValue", ID: 0x7004, type: Zcl.DataType.UINT32, max: 0xffffffff},
                    acCurrentVoltageValue: {name: "acCurrentVoltageValue", ID: 0x7005, type: Zcl.DataType.UINT32, max: 0xffffffff},
                    acCurrentPowerValue: {name: "acCurrentPowerValue", ID: 0x7006, type: Zcl.DataType.UINT32, max: 0xffffffff},
                    outlet_control_protect: {name: "outlet_control_protect", ID: 0x7007, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    energyToday: {name: "energyToday", ID: 0x7009, type: Zcl.DataType.UINT32, max: 0xffffffff},
                    energyMonth: {name: "energyMonth", ID: 0x700a, type: Zcl.DataType.UINT32, max: 0xffffffff},
                    energyYesterday: {name: "energyYesterday", ID: 0x700b, type: Zcl.DataType.UINT32, max: 0xffffffff},
                    acCurrentMaxOverloadEnable: {name: "acCurrentMaxOverloadEnable", ID: 0x700c, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    acCurrentMaxOverload: {name: "acCurrentMaxOverload", ID: 0x700d, type: Zcl.DataType.UINT32, write: true, max: 0xffffffff},
                    acVoltageMaxOverloadEnable: {name: "acVoltageMaxOverloadEnable", ID: 0x700e, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    acVoltageMaxOverload: {name: "acVoltageMaxOverload", ID: 0x700f, type: Zcl.DataType.UINT32, write: true, max: 0xffffffff},
                    acPowerMaxOverloadEnable: {name: "acPowerMaxOverloadEnable", ID: 0x7010, type: Zcl.DataType.UINT8, write: true, max: 0xff},
                    acPowerMaxOverload: {name: "acPowerMaxOverload", ID: 0x7011, type: Zcl.DataType.UINT32, write: true, max: 0xffffffff},
                    totalEnergyConsumption: {name: "totalEnergyConsumption", ID: 0x701e, type: Zcl.DataType.UINT32, max: 0xffffffff},
                },
                commands: {
                    protocolData: {name: "protocolData", ID: 0x01, parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}]},
                    clearHistory: {
                        name: "clearHistory",
                        ID: 0x0c,
                        parameters: [
                            {name: "deviceType", type: Zcl.DataType.UINT8},
                            {name: "deviceLength", type: Zcl.DataType.UINT8},
                            {name: "eventType", type: Zcl.DataType.UINT8},
                        ],
                    },
                    readRecord: {name: "readRecord", ID: 0x02, parameters: [{name: "data", type: Zcl.BuffaloZclDataType.LIST_UINT8}]},
                },
                commandsResponse: {},
            }),
            m.onOff({
                powerOnBehavior: true,
                skipDuplicateTransaction: true,
                configureReporting: true,
            }),
            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "network_indicator",
                cluster: "customClusterEwelink",
                attribute: "networkLed",
                description: "Network indicator settings, turn off/on the blue online status network indicator.",
                entityCategory: "config",
                valueOff: [false, 0],
                valueOn: [true, 1],
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "power",
                cluster: "customClusterEwelink",
                attribute: "acCurrentPowerValue",
                description: "Active power",
                unit: "W",
                access: "STATE_GET",
                reporting: {min: "10_SECONDS", max: "MAX", change: 0},
                fzConvert: (model, msg, publish, options, meta) => {
                    // Device keeps reporting a acCurrentPowerValue after turning OFF.
                    // Make sure power = 0 when turned OFF
                    // https://github.com/Koenkk/zigbee2mqtt/issues/28470
                    if ("acCurrentPowerValue" in msg.data) {
                        const power = meta.state?.state === "ON" ? msg.data.acCurrentPowerValue / 1000 : 0;
                        return {power, ac_current_power_value: power};
                    }
                },
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "current",
                cluster: "customClusterEwelink",
                attribute: "acCurrentCurrentValue",
                description: "Current",
                unit: "A",
                access: "STATE_GET",
                // https://github.com/Koenkk/zigbee2mqtt/issues/28470#issuecomment-3369116710
                reporting: {min: "10_SECONDS", max: "MAX", change: 2},
                fzConvert: (model, msg, publish, options, meta) => {
                    // Device keeps reporting a acCurrentCurrentValue after turning OFF.
                    // Make sure power = 0 when turned OFF
                    // https://github.com/Koenkk/zigbee2mqtt/issues/28470
                    if ("acCurrentCurrentValue" in msg.data) {
                        const current = meta.state?.state === "ON" ? msg.data.acCurrentCurrentValue / 1000 : 0;
                        return {current, ac_current_current_value: current};
                    }
                },
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "voltage",
                cluster: "customClusterEwelink",
                attribute: "acCurrentVoltageValue",
                description: "Voltage",
                unit: "V",
                access: "STATE_GET",
                scale: 1000,
            }),
            m.numeric<"seMetering">({
                name: "total_energy_consumption",
                homeassistant: {name: "Total energy consumption"},
                cluster: "seMetering",
                attribute: "currentSummDelivered",
                description: "CurrentSummationDelivered",
                unit: "kWh",
                access: "STATE_GET",
                fzConvert: (model, msg) => {
                    if (msg.data.currentSummDelivered === undefined) {
                        return;
                    }
                    const value = msg.data.currentSummDelivered;
                    const numericValue = typeof value === "bigint" ? Number(value) : value;
                    if (typeof numericValue !== "number" || numericValue === 0xffffffffffff || Number.isNaN(numericValue)) {
                        return;
                    }

                    const multiplier = (msg.endpoint.getClusterAttributeValue("seMetering", "multiplier") as number) || 1;
                    const divisor = (msg.endpoint.getClusterAttributeValue("seMetering", "divisor") as number) || 1000;
                    const factor = divisor ? multiplier / divisor : 1;
                    return {total_energy_consumption: numericValue * factor};
                },
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "energy_today",
                homeassistant: {name: "Energy today"},
                cluster: "customClusterEwelink",
                attribute: "energyToday",
                description: "Electricity consumption for the day",
                unit: "kWh",
                scale: 1000,
                access: "STATE_GET",
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "energy_month",
                homeassistant: {name: "Energy month"},
                cluster: "customClusterEwelink",
                attribute: "energyMonth",
                description: "Electricity consumption for the month",
                unit: "kWh",
                scale: 1000,
                access: "STATE_GET",
            }),
            m.numeric<"customClusterEwelink", SonoffEwelink>({
                name: "energy_yesterday",
                homeassistant: {name: "Energy yesterday", stateClass: null},
                cluster: "customClusterEwelink",
                attribute: "energyYesterday",
                description: "Electricity consumption for the yesterday",
                unit: "kWh",
                scale: 1000,
                access: "STATE_GET",
            }),

            m.binary<"customClusterEwelink", SonoffEwelink>({
                name: "outlet_control_protect",
                cluster: "customClusterEwelink",
                attribute: "outlet_control_protect",
                description:
                    "When enabled, the device turns off immediately when the configured threshold is reached. After protection is triggered, it can only be restored manually and cannot be turned on via Z2M.",
                valueOff: [false, 0],
                valueOn: [true, 1],
                entityCategory: "config",
            }),
            m.binary<"customClusterEwelink", SonoffBasicZB1GSP>({
                name: "ac_current_max_overload_enable",
                cluster: "customClusterEwelink",
                attribute: "acCurrentMaxOverloadEnable",
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                description: "AC current overload protection enable",
                access: "ALL",
                entityCategory: "config",
            }),
            m.numeric<"customClusterEwelink", SonoffBasicZB1GSP>({
                name: "ac_current_max_overload",
                cluster: "customClusterEwelink",
                attribute: "acCurrentMaxOverload",
                description: "AC current overload threshold",
                unit: "A",
                scale: 1000,
                valueMin: 0.1,
                valueMax: 15,
                valueStep: 0.1,
                access: "ALL",
                entityCategory: "config",
            }),
            m.binary<"customClusterEwelink", SonoffBasicZB1GSP>({
                name: "ac_voltage_max_overload_enable",
                cluster: "customClusterEwelink",
                attribute: "acVoltageMaxOverloadEnable",
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                description: "AC voltage overload protection enable",
                access: "ALL",
                entityCategory: "config",
            }),
            m.numeric<"customClusterEwelink", SonoffBasicZB1GSP>({
                name: "ac_voltage_max_overload",
                cluster: "customClusterEwelink",
                attribute: "acVoltageMaxOverload",
                description: "AC voltage overload threshold (runtime validated by detected supply band)",
                unit: "V",
                scale: 1000,
                valueMin: 85,
                valueMax: 277,
                valueStep: 1,
                access: "ALL",
                entityCategory: "config",
            }),
            m.binary<"customClusterEwelink", SonoffBasicZB1GSP>({
                name: "ac_power_max_overload_enable",
                cluster: "customClusterEwelink",
                attribute: "acPowerMaxOverloadEnable",
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                description: "AC power overload protection enable",
                access: "ALL",
                entityCategory: "config",
            }),
            m.numeric<"customClusterEwelink", SonoffBasicZB1GSP>({
                name: "ac_power_max_overload",
                cluster: "customClusterEwelink",
                attribute: "acPowerMaxOverload",
                description: "AC power overload threshold (runtime validated by detected supply band)",
                unit: "W",
                scale: 1000,
                valueMin: 10,
                valueMax: 3600,
                valueStep: 1,
                access: "ALL",
                entityCategory: "config",
            }),
            sonoffExtend.readConsumptionRecord("customClusterEwelink", "readRecord"),
            sonoffExtend.clearConsumptionHistory(),
            sonoffExtend.inchingControlSet(),
        ],
        ota: true,
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff", "customClusterEwelink", "seMetering"]);
            await reporting.onOff(endpoint, {min: 1, max: 1800, change: 0});
            await endpoint.read<"customClusterEwelink", SonoffEwelink>(
                "customClusterEwelink",
                ["acCurrentCurrentValue", "acCurrentVoltageValue", "acCurrentPowerValue", 0x7003, "outlet_control_protect", "totalEnergyConsumption"],
                defaultResponseOptions,
            );
            await endpoint.configureReporting<"customClusterEwelink", SonoffEwelink>("customClusterEwelink", [
                {attribute: "energyMonth", minimumReportInterval: 60, maximumReportInterval: 3600, reportableChange: 50},
                {attribute: "energyYesterday", minimumReportInterval: 60, maximumReportInterval: 3600, reportableChange: 50},
                {attribute: "energyToday", minimumReportInterval: 60, maximumReportInterval: 3600, reportableChange: 50},
                {attribute: "totalEnergyConsumption", minimumReportInterval: 60, maximumReportInterval: 3600, reportableChange: 50},
            ]);
            await endpoint.read("seMetering", ["multiplier", "divisor"]);
            await reporting.currentSummDelivered(endpoint);
        },
    },
    {
        zigbeeModel: ["CK-TLSR8656-SS5-01(7037)", "CK-TLSR8656-Z123SE24DY-01(7037)"],
        model: "CK-TLSR8656-SS5-01(7037)",
        vendor: "eWeLink",
        whiteLabel: [
            {
                model: "CK-TLSR8656-Z123SE24DY-01(7037)",
                vendor: "eWeLink",
                fingerprint: [{modelID: "CK-TLSR8656-Z123SE24DY-01(7037)", manufacturerName: "eWeLink"}],
            },
        ],
        description: "Zigbee CO sensor",
        ota: true,
        extend: [
            ewelinkBattery(),
            m.iasZoneAlarm({zoneType: "carbon_monoxide", zoneAttributes: ["alarm_1"]}),
            m.numeric({
                name: "co",
                unit: "ppm",
                valueMin: 0,
                valueMax: 1000,
                cluster: "msCarbonMonoxide",
                attribute: "measuredValue",
                description: "The measured CO level",
                access: "STATE_GET",
            }),
            m.bindCluster({cluster: "genPollCtrl", clusterType: "input"}),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            await reporting.bind(endpoint, coordinatorEndpoint, ["msCarbonMonoxide", "ssIasZone"]);
            await endpoint.read("genPowerCfg", ["batteryPercentageRemaining", "batteryVoltage"]);
            await endpoint.read("msCarbonMonoxide", ["measuredValue"]);
            await endpoint.read("ssIasZone", ["zoneStatus", "zoneState", "iasCieAddr", "zoneId"]);
        },
    },
    {
        zigbeeModel: ["SNZT-03P"],
        model: "SNZT-03P",
        vendor: "SONOFF",
        description: "Smart Motion Sensor",
        extend: [
            m.deviceAddCustomCluster("customClusterEwelink", {
                name: "customClusterEwelink",
                ID: 0xfc11,
                attributes: {
                    illuminationCompensationOffset: {
                        name: "illuminationCompensationOffset",
                        ID: 0x2018,
                        type: Zcl.DataType.INT16,
                        write: true,
                    },
                },
                commands: {},
                commandsResponse: {},
            }),
            m.occupancy({reporting: false}),
            m.illuminance({reporting: false}),
            m.battery({percentage: true, voltage: false}),
            m.numeric({
                name: "pir_occupied_to_unoccupied_delay",
                cluster: "msOccupancySensing",
                attribute: {ID: 0x0010, type: Zcl.DataType.UINT16},
                description: "Detection Duration",
                valueMin: 5,
                valueMax: 60,
                unit: "s",
                access: "ALL",
                entityCategory: "config",
                label: "Detection Duration",
                fzConvert: (model, msg) => {
                    const data = msg.data as Record<string, unknown>;
                    // This device is not fully spec-compliant and may report this value via raw attribute keys.
                    const candidates = [data.pirOToUDelay, data["16"], data["15360"]];
                    const value = candidates.find((candidate) => typeof candidate === "number");
                    if (typeof value === "number") {
                        return {pir_occupied_to_unoccupied_delay: value};
                    }
                },
            }),
            m.numeric<"customClusterEwelink", SonoffSnzt03p>({
                name: "illumination_compensation_offset",
                cluster: "customClusterEwelink",
                attribute: "illuminationCompensationOffset",
                description: "Light intensity calibration offset",
                label: "Illumination calibration",
                valueMin: -1000,
                valueMax: 1000,
                unit: "lx",
                entityCategory: "config",
                access: "ALL",
            }),
        ],
        ota: true,
    },
    {
        zigbeeModel: ["SNZT-04P"],
        model: "SNZT-04P",
        vendor: "SONOFF",
        description: "Smart Door/Window Sensor",
        version: "0.0.1",
        extend: [
            m.iasZoneAlarm({zoneType: "contact", zoneAttributes: ["alarm_1"]}),
            m.binary({
                name: "tamper",
                cluster: 0xfc11,
                attribute: {ID: 0x2000, type: 0x20},
                description: "Tamper-proof status",
                valueOn: [true, 0x01],
                valueOff: [false, 0x00],
                zigbeeCommandOptions: {manufacturerCode: Zcl.ManufacturerCode.SHENZHEN_COOLKIT_TECHNOLOGY_CO_LTD},
                access: "STATE_GET",
            }),
            m.battery({percentageReportingConfig: {min: 3600, max: 7200, change: 2}}),
        ],
        ota: true,
    },
    {
        zigbeeModel: ["SS-Z2N"],
        model: "SS-Z2N",
        vendor: "SONOFF",
        description: "Soil temperature and humidity sensor",
        extend: [
            m.deviceAddCustomCluster("customClusterEwelink", {
                name: "customClusterEwelink",
                ID: 0xfc11,
                attributes: {
                    temperatureUnits: {name: "temperatureUnits", ID: 0x0007, type: Zcl.DataType.UINT16, write: true},
                    temperatureCalibration: {name: "temperatureCalibration", ID: 0x2003, type: Zcl.DataType.INT16, write: true},
                    humidityCalibration: {name: "humidityCalibration", ID: 0x2004, type: Zcl.DataType.INT16, write: true},
                    measureInterval: {name: "measureInterval", ID: 0x202d, type: Zcl.DataType.UINT16, write: true},
                    temperatureMaxInHour: {name: "temperatureMaxInHour", ID: 0x2008, type: Zcl.DataType.INT16},
                    temperatureMinInHour: {name: "temperatureMinInHour", ID: 0x2009, type: Zcl.DataType.INT16},
                    temperatureAverInHour: {name: "temperatureAverInHour", ID: 0x200a, type: Zcl.DataType.INT16},
                    humidityMaxInHour: {name: "humidityMaxInHour", ID: 0x200b, type: Zcl.DataType.UINT16},
                    humidityMinInHour: {name: "humidityMinInHour", ID: 0x200c, type: Zcl.DataType.UINT16},
                    humidityAverInHour: {name: "humidityAverInHour", ID: 0x200d, type: Zcl.DataType.UINT16},
                    comfortTemperatureMax: {name: "comfortTemperatureMax", ID: 0x0003, type: Zcl.DataType.INT16, write: true},
                    comfortTemperatureMin: {name: "comfortTemperatureMin", ID: 0x0004, type: Zcl.DataType.INT16, write: true},
                    comfortHumidityMin: {name: "comfortHumidityMin", ID: 0x0005, type: Zcl.DataType.UINT16, write: true},
                    comfortHumidityMax: {name: "comfortHumidityMax", ID: 0x0006, type: Zcl.DataType.UINT16, write: true},
                    frostProtectionTemperature: {name: "frostProtectionTemperature", ID: 0x6002, type: Zcl.DataType.INT16, write: true},
                    temperatureThresholdEnable: {name: "temperatureThresholdEnable", ID: 0x202a, type: Zcl.DataType.UINT8, write: true},
                    humidityThresholdEnable: {name: "humidityThresholdEnable", ID: 0x202b, type: Zcl.DataType.UINT8, write: true},
                    frostThresholdEnable: {name: "frostThresholdEnable", ID: 0x202c, type: Zcl.DataType.UINT8, write: true},
                },
                commands: {
                    refreshMeasurements: {name: "refreshMeasurements", ID: 0x00, parameters: []},
                },
                commandsResponse: {},
            }),
            sonoffExtend.ssZ2nRefreshMeasurements(),
            // official clusters
            m.battery({
                // Battery percentage reporting interval from the firmware spec (1620s / 1740s / Δ2%).
                percentageReportingConfig: {min: 1620, max: 1740, change: 2},
            }),
            m.temperature({valueMin: -20, valueMax: 60, reporting: {min: 120, max: 3600, change: 100}}),
            m.soilMoisture({valueMin: 0, valueMax: 100, reporting: {min: 120, max: 3600, change: 300}}),
            m.bindCluster({cluster: "genPollCtrl", clusterType: "input"}),

            // attributes
            m.numeric<"customClusterEwelink", SonoffSsZ2n>({
                name: "temperature_calibration",
                cluster: "customClusterEwelink",
                attribute: "temperatureCalibration",
                entityCategory: "config",
                description: "Offset to add/subtract to the reported temperature.",
                valueMin: -10,
                valueMax: 10,
                scale: 100,
                valueStep: 0.1,
                unit: "°C",
            }),
            m.numeric<"customClusterEwelink", SonoffSsZ2n>({
                name: "humidity_calibration",
                cluster: "customClusterEwelink",
                attribute: "humidityCalibration",
                entityCategory: "config",
                description: "Offset added to or subtracted from the reported soil moisture value.",
                valueMin: -100,
                valueMax: 100,
                scale: 100,
                valueStep: 1,
                unit: "%",
            }),
            m.enumLookup<"customClusterEwelink", SonoffSsZ2n>({
                name: "measure_interval",
                lookup: {"2_min": 0, "5_min": 1, "15_min": 2, "30_min": 3, "1_hour": 4, "2_hours": 5},
                cluster: "customClusterEwelink",
                attribute: "measureInterval",
                entityCategory: "config",
                description: "Set the interval for scheduled measurements and reports. Default: 5 minutes.",
            }),
            m.numeric<"customClusterEwelink", SonoffSsZ2n>({
                name: "comfort_temperature_min",
                homeassistant: {name: "Comfort temperature min"},
                cluster: "customClusterEwelink",
                attribute: "comfortTemperatureMin",
                entityCategory: "config",
                description: "Soil temperature below this value is classified as low. Default: 8 °C.",
                valueMin: -20,
                valueMax: 60,
                valueStep: 1,
                scale: 100,
                unit: "°C",
                tzConvertSet: ssZ2nThresholdConvertSet({
                    attribute: "comfortTemperatureMin",
                    statusKey: "temperature_status",
                    pairKey: "comfort_temperature_max",
                    measureKey: "temperature",
                    isMin: true,
                }),
            }),
            m.numeric<"customClusterEwelink", SonoffSsZ2n>({
                name: "comfort_temperature_max",
                homeassistant: {name: "Comfort temperature max"},
                cluster: "customClusterEwelink",
                attribute: "comfortTemperatureMax",
                entityCategory: "config",
                description: "Soil temperature above this value is classified as high. Default: 32 °C.",
                valueMin: -20,
                valueMax: 60,
                valueStep: 1,
                scale: 100,
                unit: "°C",
                tzConvertSet: ssZ2nThresholdConvertSet({
                    attribute: "comfortTemperatureMax",
                    statusKey: "temperature_status",
                    pairKey: "comfort_temperature_min",
                    measureKey: "temperature",
                    isMin: false,
                }),
            }),
            // SS-Z2N: derived soil temperature status, recomputed on every temperature report.
            m.enumLookup({
                name: "temperature_status",
                cluster: "msTemperatureMeasurement",
                // Derived expose with no attribute of its own: `measuredValue` is only a placeholder and `lookup` just supplies the enum keys.
                attribute: "measuredValue",
                lookup: {Low: 0, Normal: 1, High: 2},
                access: "STATE",
                label: "Soil temperature status",
                description: "Current soil temperature status based on the configured temperature thresholds.",
                fzConvert: (model, msg, publish, options, meta) => {
                    const measuredValue = msg.data.measuredValue;
                    if (typeof measuredValue !== "number") {
                        return;
                    }
                    const status = ssZ2nClassifyStatus(measuredValue / 100, meta.state?.comfort_temperature_min, meta.state?.comfort_temperature_max);
                    return status === undefined ? undefined : {temperature_status: status};
                },
            }),
            m.numeric<"customClusterEwelink", SonoffSsZ2n>({
                name: "comfort_humidity_min",
                cluster: "customClusterEwelink",
                attribute: "comfortHumidityMin",
                entityCategory: "config",
                description: "Soil moisture below this value is classified as low. Default: 15%.",
                valueMin: 1,
                valueMax: 99,
                valueStep: 1,
                scale: 100,
                unit: "%",
                tzConvertSet: ssZ2nThresholdConvertSet({
                    attribute: "comfortHumidityMin",
                    statusKey: "humidity_status",
                    pairKey: "comfort_humidity_max",
                    measureKey: "soil_moisture",
                    isMin: true,
                }),
            }),
            m.numeric<"customClusterEwelink", SonoffSsZ2n>({
                name: "comfort_humidity_max",
                cluster: "customClusterEwelink",
                attribute: "comfortHumidityMax",
                entityCategory: "config",
                description: "Soil moisture above this value is classified as high. Default: 30%.",
                valueMin: 1,
                valueMax: 99,
                valueStep: 1,
                scale: 100,
                unit: "%",
                tzConvertSet: ssZ2nThresholdConvertSet({
                    attribute: "comfortHumidityMax",
                    statusKey: "humidity_status",
                    pairKey: "comfort_humidity_min",
                    measureKey: "soil_moisture",
                    isMin: false,
                }),
            }),
            // SS-Z2N: derived soil moisture status, recomputed on every moisture report.
            m.enumLookup({
                name: "humidity_status",
                cluster: "msSoilMoisture",
                // Derived expose with no attribute of its own: `measuredValue` is only a placeholder and `lookup` just supplies the enum keys.
                attribute: "measuredValue",
                lookup: {Low: 0, Normal: 1, High: 2},
                access: "STATE",
                label: "Soil moisture status",
                description: "Current soil moisture status based on the configured moisture thresholds.",
                fzConvert: (model, msg, publish, options, meta) => {
                    const measuredValue = msg.data.measuredValue;
                    if (typeof measuredValue !== "number") {
                        return;
                    }
                    const status = ssZ2nClassifyStatus(measuredValue / 100, meta.state?.comfort_humidity_min, meta.state?.comfort_humidity_max);
                    return status === undefined ? undefined : {humidity_status: status};
                },
            }),
            // Frost alarm range -10~20℃ with default 5℃, per PRD §5.8.4.
            m.numeric<"customClusterEwelink", SonoffSsZ2n>({
                name: "frost_protection_temperature",
                cluster: "customClusterEwelink",
                attribute: "frostProtectionTemperature",
                entityCategory: "config",
                description: "Soil temperature below this value indicates a risk of frost. Default: 5 °C.",
                valueMin: -10,
                valueMax: 20,
                valueStep: 1,
                scale: 100,
                unit: "°C",
                tzConvertSet: ssZ2nFrostThresholdConvertSet,
            }),
            // SS-Z2N: derived frost risk status, recomputed on every temperature report.
            m.enumLookup({
                name: "frost_risk_status",
                cluster: "msTemperatureMeasurement",
                // Derived expose with no attribute of its own: `measuredValue` is only a placeholder and `lookup` just supplies the enum keys.
                attribute: "measuredValue",
                lookup: {Risk: 0, Normal: 1},
                access: "STATE",
                label: "Frost risk status",
                description: "Current frost risk status based on the configured frost risk temperature threshold.",
                fzConvert: (model, msg, publish, options, meta) => {
                    const measuredValue = msg.data.measuredValue;
                    if (typeof measuredValue !== "number") {
                        return;
                    }
                    const frostRisk = ssZ2nClassifyFrostRisk(measuredValue / 100, meta.state?.frost_protection_temperature);
                    return frostRisk === undefined ? undefined : {frost_risk_status: frostRisk};
                },
            }),
            m.binary<"customClusterEwelink", SonoffSsZ2n>({
                name: "temperature_threshold_enable",
                cluster: "customClusterEwelink",
                attribute: "temperatureThresholdEnable",
                entityCategory: "config",
                description:
                    "Enables/disables the temperature threshold alarm. Note: wake up the device by pressing the button on the back before changing this value.",
                valueOn: ["ON", 0x01],
                valueOff: ["OFF", 0x00],
            }),
            m.binary<"customClusterEwelink", SonoffSsZ2n>({
                name: "humidity_threshold_enable",
                cluster: "customClusterEwelink",
                attribute: "humidityThresholdEnable",
                entityCategory: "config",
                description:
                    "Enables/disables the humidity threshold alarm. Note: wake up the device by pressing the button on the back before changing this value.",
                valueOn: ["ON", 0x01],
                valueOff: ["OFF", 0x00],
            }),
            m.binary<"customClusterEwelink", SonoffSsZ2n>({
                name: "frost_threshold_enable",
                cluster: "customClusterEwelink",
                attribute: "frostThresholdEnable",
                entityCategory: "config",
                description:
                    "Enables/disables the frost protection threshold alarm. Note: wake up the device by pressing the button on the back before changing this value.",
                valueOn: ["ON", 0x01],
                valueOff: ["OFF", 0x00],
            }),
            m.numeric<"customClusterEwelink", SonoffSsZ2n>({
                name: "temperature_max_in_hour",
                cluster: "customClusterEwelink",
                attribute: "temperatureMaxInHour",
                description: "Maximum temperature recorded in the last hour",
                access: "STATE_GET",
                scale: 100,
                unit: "°C",
            }),
            m.numeric<"customClusterEwelink", SonoffSsZ2n>({
                name: "temperature_min_in_hour",
                cluster: "customClusterEwelink",
                attribute: "temperatureMinInHour",
                description: "Minimum temperature recorded in the last hour",
                access: "STATE_GET",
                scale: 100,
                unit: "°C",
            }),
            m.numeric<"customClusterEwelink", SonoffSsZ2n>({
                name: "temperature_aver_in_hour",
                cluster: "customClusterEwelink",
                attribute: "temperatureAverInHour",
                description: "Average temperature recorded in the last hour",
                access: "STATE_GET",
                scale: 100,
                unit: "°C",
            }),
            m.numeric<"customClusterEwelink", SonoffSsZ2n>({
                name: "humidity_max_in_hour",
                cluster: "customClusterEwelink",
                attribute: "humidityMaxInHour",
                description: "Maximum humidity recorded in the last hour",
                access: "STATE_GET",
                scale: 100,
                unit: "%",
            }),
            m.numeric<"customClusterEwelink", SonoffSsZ2n>({
                name: "humidity_min_in_hour",
                cluster: "customClusterEwelink",
                attribute: "humidityMinInHour",
                description: "Minimum humidity recorded in the last hour",
                access: "STATE_GET",
                scale: 100,
                unit: "%",
            }),
            m.numeric<"customClusterEwelink", SonoffSsZ2n>({
                name: "humidity_aver_in_hour",
                cluster: "customClusterEwelink",
                attribute: "humidityAverInHour",
                description: "Average humidity recorded in the last hour",
                access: "STATE_GET",
                scale: 100,
                unit: "%",
            }),
        ],
        ota: true,
    },
    {
        zigbeeModel: ["CAM-Router"],
        model: "CAM-Router",
        vendor: "SONOFF",
        description: "CAM Outdoor DUO Dual-Lens Smart Security Camera with Switchable Zigbee Hub and Router Modes",
        fromZigbee: [fz.linkquality_from_basic],
        toZigbee: [],
        extend: [m.forcePowerSource({powerSource: "Mains (single phase)"})],
    },
];
