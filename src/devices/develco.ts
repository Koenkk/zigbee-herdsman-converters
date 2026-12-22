import {Zcl} from "zigbee-herdsman";
import * as fz from "../converters/fromZigbee";
import * as tz from "../converters/toZigbee";
import * as constants from "../lib/constants";
import {type DevelcoGenBasic, type DevelcoIasZone, type DevelcoSeMetering, develcoModernExtend} from "../lib/develco";
import * as exposes from "../lib/exposes";
import {logger} from "../lib/logger";
import * as m from "../lib/modernExtend";
import * as reporting from "../lib/reporting";
import type {DefinitionWithExtend, Fz, KeyValue, KeyValueAny, Tz} from "../lib/types";
import * as utils from "../lib/utils";

const e = exposes.presets;
const ea = exposes.access;

const NS = "zhc:develco";
// develco specific cosntants
const manufacturerOptions = {manufacturerCode: Zcl.ManufacturerCode.DEVELCO};

/* MOSZB-1xx - ledControl - bitmap8 - r/w
 * 0x00 Disable LED when movement is detected.
 * 0x01 Enables periodic fault flashes. These flashes are used to indicate e.g. low battery level.
 * 0x02 Enables green application defined LED. This is e.g. used to indicate motion detection.
 * Default value 0xFF ( seems to be fault + motion)
 */
const develcoLedControlMap = {
    0: "off",
    1: "fault_only",
    2: "motion_only",
    255: "both",
};

const zhemi101Uint48Max = 0xffffffffffff;
// UI hint only. The authoritative max depends on reported multiplier/divisor and is checked in convertSet.
const zhemi101UnitSummationUiMax = Number.MAX_SAFE_INTEGER;
const zhemi101UnitOfMeasure = {
    kWh: 0x00,
    cubicMeters: 0x01,
    cubicFeet: 0x02,
    ccf: 0x03,
    usGallons: 0x04,
    imperialGallons: 0x05,
    btu: 0x06,
    liters: 0x07,
} as const;
const zhemi101MeteringDeviceType = {
    electricity: 0x00,
    gas: 0x01,
    water: 0x02,
} as const;
const zhemi101UnitInfo: Record<number, {kind: "energy" | "volume"; factorToTarget: number}> = {
    [zhemi101UnitOfMeasure.kWh]: {kind: "energy", factorToTarget: 1},
    [zhemi101UnitOfMeasure.cubicMeters]: {kind: "volume", factorToTarget: 1},
    [zhemi101UnitOfMeasure.cubicFeet]: {kind: "volume", factorToTarget: 0.028316846592},
    [zhemi101UnitOfMeasure.ccf]: {kind: "volume", factorToTarget: 2.8316846592},
    [zhemi101UnitOfMeasure.usGallons]: {kind: "volume", factorToTarget: 0.003785411784},
    [zhemi101UnitOfMeasure.imperialGallons]: {kind: "volume", factorToTarget: 0.00454609},
    [zhemi101UnitOfMeasure.btu]: {kind: "energy", factorToTarget: 0.00029307107017222},
    [zhemi101UnitOfMeasure.liters]: {kind: "volume", factorToTarget: 0.001},
};
const zhemi101MeterConfigCache = new Map<string, KeyValueAny>();

const zhemi101ToNumber = (value: unknown): number | undefined => {
    if (typeof value === "bigint") return Number(value);
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() !== "") {
        const parsed = Number(value);
        if (Number.isFinite(parsed)) return parsed;
    }
};

const zhemi101FirstDefined = (...values: unknown[]): unknown => values.find((value) => value !== undefined && value !== null);

const zhemi101EndpointId = (endpoint: KeyValueAny): number | string => endpoint.ID ?? endpoint.id ?? endpoint.endpointID ?? "default";

const zhemi101MeterConfigKey = (entity: KeyValueAny): string =>
    `${entity.device?.ieeeAddr ?? entity.getDevice?.()?.ieeeAddr ?? "unknown"}/${zhemi101EndpointId(entity)}`;

const zhemi101DecodeInterfaceMode = (value: unknown): unknown => {
    if (typeof value === "string") return value;
    const numericValue = zhemi101ToNumber(value);
    return numericValue !== undefined && constants.develcoInterfaceMode[numericValue] !== undefined
        ? constants.develcoInterfaceMode[numericValue]
        : value;
};

const zhemi101ApplyInterfaceMode = (cache: KeyValueAny, interfaceMode: unknown, force: boolean): KeyValueAny => {
    const modeChanged = cache.interfaceMode !== interfaceMode;
    cache.interfaceMode = interfaceMode;

    if (force || modeChanged) {
        delete cache.multiplier;
        delete cache.divisor;
        delete cache.summationFormatting;
        delete cache.demandFormatting;
        delete cache.unitOfMeasure;
        delete cache.meteringDeviceType;
    }

    if ((force || modeChanged || cache.unitOfMeasure === undefined) && interfaceMode === "electricity") {
        cache.unitOfMeasure = zhemi101UnitOfMeasure.kWh;
    } else if ((force || modeChanged || cache.unitOfMeasure === undefined) && (interfaceMode === "gas" || interfaceMode === "water")) {
        cache.unitOfMeasure = zhemi101UnitOfMeasure.cubicMeters;
    }

    if ((force || modeChanged || cache.meteringDeviceType === undefined) && interfaceMode === "electricity") {
        cache.meteringDeviceType = zhemi101MeteringDeviceType.electricity;
    } else if ((force || modeChanged || cache.meteringDeviceType === undefined) && interfaceMode === "gas") {
        cache.meteringDeviceType = zhemi101MeteringDeviceType.gas;
    } else if ((force || modeChanged || cache.meteringDeviceType === undefined) && interfaceMode === "water") {
        cache.meteringDeviceType = zhemi101MeteringDeviceType.water;
    }

    return cache;
};

const zhemi101ApplyStandardMeteringAttributes = (cache: KeyValueAny, data: KeyValueAny): KeyValueAny => {
    const summationFormatting = zhemi101FirstDefined(data.summaFormatting, data.summationFormatting);
    if (data.unitOfMeasure !== undefined) cache.unitOfMeasure = data.unitOfMeasure;
    if (data.multiplier !== undefined) cache.multiplier = data.multiplier;
    if (data.divisor !== undefined) cache.divisor = data.divisor;
    if (summationFormatting !== undefined) cache.summationFormatting = summationFormatting;
    if (data.demandFormatting !== undefined) cache.demandFormatting = data.demandFormatting;
    if (data.meteringDeviceType !== undefined) cache.meteringDeviceType = data.meteringDeviceType;
    return cache;
};

const zhemi101ReadMeteringConfiguration = async (entity: KeyValueAny): Promise<void> => {
    const key = zhemi101MeterConfigKey(entity);
    const cache = zhemi101MeterConfigCache.get(key) ?? {};
    const data = await entity.read("seMetering", [
        "unitOfMeasure",
        "multiplier",
        "divisor",
        "summaFormatting",
        "demandFormatting",
        "meteringDeviceType",
    ]);
    zhemi101MeterConfigCache.set(key, zhemi101ApplyStandardMeteringAttributes(cache, data));
};

const zhemi101UpdateMeterConfigFromMessage = (
    msg: Fz.Message<"seMetering", DevelcoSeMetering, ["attributeReport", "readResponse"]>,
    meta: Fz.Meta,
): KeyValueAny => {
    const key = zhemi101MeterConfigKey(msg.endpoint);
    const cache = zhemi101MeterConfigCache.get(key) ?? {};
    const data = msg.data as KeyValueAny;

    if (data.develcoInterfaceMode !== undefined) {
        zhemi101ApplyInterfaceMode(cache, zhemi101DecodeInterfaceMode(data.develcoInterfaceMode), false);
    } else if (cache.interfaceMode === undefined && meta.state?.interface_mode !== undefined) {
        zhemi101ApplyInterfaceMode(cache, meta.state.interface_mode, false);
    }

    zhemi101MeterConfigCache.set(key, zhemi101ApplyStandardMeteringAttributes(cache, data));
    return zhemi101MeterConfigCache.get(key) ?? {};
};

const zhemi101GetCachedAttribute = (
    msg: Fz.Message<"seMetering", DevelcoSeMetering, ["attributeReport", "readResponse"]>,
    attribute: string,
): unknown => {
    try {
        return msg.endpoint.getClusterAttributeValue("seMetering", attribute);
    } catch {
        return undefined;
    }
};

const zhemi101GetCachedEntityAttribute = (entity: KeyValueAny, attribute: string): unknown => {
    try {
        return entity.getClusterAttributeValue("seMetering", attribute);
    } catch {
        return undefined;
    }
};

const zhemi101GetMeterConfig = (
    msg: Fz.Message<"seMetering", DevelcoSeMetering, ["attributeReport", "readResponse"]>,
    meta: Fz.Meta,
): KeyValueAny => {
    const cached = zhemi101MeterConfigCache.get(zhemi101MeterConfigKey(msg.endpoint)) ?? {};
    const interfaceMode = zhemi101FirstDefined(cached.interfaceMode, meta.state?.interface_mode);

    return {
        interfaceMode,
        unitOfMeasure: zhemi101FirstDefined(
            cached.unitOfMeasure,
            zhemi101GetCachedAttribute(msg, "unitOfMeasure"),
            interfaceMode === "electricity"
                ? zhemi101UnitOfMeasure.kWh
                : interfaceMode === "gas" || interfaceMode === "water"
                  ? zhemi101UnitOfMeasure.cubicMeters
                  : undefined,
        ),
        meteringDeviceType: zhemi101FirstDefined(
            cached.meteringDeviceType,
            zhemi101GetCachedAttribute(msg, "meteringDeviceType"),
            interfaceMode === "electricity"
                ? zhemi101MeteringDeviceType.electricity
                : interfaceMode === "gas"
                  ? zhemi101MeteringDeviceType.gas
                  : interfaceMode === "water"
                    ? zhemi101MeteringDeviceType.water
                    : undefined,
        ),
        multiplier: zhemi101FirstDefined(cached.multiplier, zhemi101GetCachedAttribute(msg, "multiplier"), 1),
        divisor: zhemi101FirstDefined(cached.divisor, zhemi101GetCachedAttribute(msg, "divisor"), 1000),
        summationFormatting: zhemi101FirstDefined(cached.summationFormatting, zhemi101GetCachedAttribute(msg, "summaFormatting")),
        demandFormatting: zhemi101FirstDefined(cached.demandFormatting, zhemi101GetCachedAttribute(msg, "demandFormatting")),
    };
};

const zhemi101PublishMissingMeterConfig = (payload: KeyValueAny, meta: Fz.Meta, config: KeyValueAny) => {
    const fields = {
        unit_of_measure: config.unitOfMeasure,
        metering_device_type: config.meteringDeviceType,
        multiplier: config.multiplier,
        divisor: config.divisor,
        summation_formatting: config.summationFormatting,
        demand_formatting: config.demandFormatting,
    };

    for (const [property, value] of Object.entries(fields)) {
        if (value !== undefined && meta.state?.[property] == null) {
            payload[property] = value;
        }
    }
};

const zhemi101GetMeterConfigFromEntity = (entity: KeyValueAny, meta: Tz.Meta): KeyValueAny => {
    const cached = zhemi101MeterConfigCache.get(zhemi101MeterConfigKey(entity)) ?? {};
    const interfaceMode = zhemi101FirstDefined(cached.interfaceMode, meta.state?.interface_mode);

    return {
        interfaceMode,
        unitOfMeasure: zhemi101FirstDefined(
            cached.unitOfMeasure,
            zhemi101GetCachedEntityAttribute(entity, "unitOfMeasure"),
            interfaceMode === "electricity"
                ? zhemi101UnitOfMeasure.kWh
                : interfaceMode === "gas" || interfaceMode === "water"
                  ? zhemi101UnitOfMeasure.cubicMeters
                  : undefined,
        ),
        multiplier: zhemi101FirstDefined(cached.multiplier, zhemi101GetCachedEntityAttribute(entity, "multiplier"), 1),
        divisor: zhemi101FirstDefined(cached.divisor, zhemi101GetCachedEntityAttribute(entity, "divisor"), 1000),
    };
};

const zhemi101Scale = (config: KeyValueAny): number => {
    return zhemi101Scaling(config).scale;
};

const zhemi101Scaling = (config: KeyValueAny): {multiplier: number; divisor: number; scale: number} => {
    const multiplier = zhemi101ToNumber(config.multiplier);
    const divisor = zhemi101ToNumber(config.divisor);
    const effectiveMultiplier = multiplier ?? 1;
    const effectiveDivisor = divisor ?? 1000;
    const scale = effectiveMultiplier !== 0 && effectiveDivisor !== 0 ? effectiveMultiplier / effectiveDivisor : 1;
    return {multiplier: effectiveMultiplier, divisor: effectiveDivisor, scale};
};

const zhemi101DecimalsFromDivisor = (divisor: unknown): number => {
    const value = zhemi101ToNumber(divisor);
    if (value === undefined || value <= 0) return 3;
    const log10 = Math.log10(value);
    return Number.isInteger(log10) ? log10 : 3;
};

const zhemi101DecimalsFromFormatting = (formatting: unknown, fallback: number): number => {
    const value = zhemi101ToNumber(formatting);
    return value === undefined ? fallback : value & 0x07;
};

const zhemi101NormalizeMeterValue = (rawValue: unknown, config: KeyValueAny, isDemand: boolean): number | undefined => {
    const raw = zhemi101ToNumber(rawValue);
    if (raw === undefined || raw === zhemi101Uint48Max) return undefined;

    const unitInfo = zhemi101UnitInfo[zhemi101ToNumber(config.unitOfMeasure) ?? -1];
    if (unitInfo === undefined) return undefined;

    // The spec scales electric demand to kW; Z2M's power property is W.
    const factorToTarget = isDemand && unitInfo.kind === "energy" ? unitInfo.factorToTarget * 1000 : unitInfo.factorToTarget;
    const normalized = raw * zhemi101Scale(config) * factorToTarget;
    const sourceDecimals = zhemi101DecimalsFromFormatting(
        isDemand ? config.demandFormatting : config.summationFormatting,
        zhemi101DecimalsFromDivisor(config.divisor),
    );
    const extraDecimals = factorToTarget === 1 ? 0 : factorToTarget < 1 ? Math.ceil(-Math.log10(factorToTarget)) + 2 : 2;
    return utils.precisionRound(normalized, Math.min(9, sourceDecimals + extraDecimals));
};

const zhemi101FormatRational = (numerator: bigint, denominator: bigint): string => {
    const integer = numerator / denominator;
    const remainder = numerator % denominator;
    if (remainder === 0n) return integer.toString();

    let fraction = "";
    let scaledRemainder = remainder;
    for (let i = 0; i < 12 && scaledRemainder !== 0n; i++) {
        scaledRemainder *= 10n;
        fraction += (scaledRemainder / denominator).toString();
        scaledRemainder %= denominator;
    }

    return `${integer.toString()}.${fraction.replace(/0+$/, "")}`;
};

const zhemi101FormatUnitSummationMax = (config: KeyValueAny, unitInfo: {factorToTarget: number}): string => {
    const {multiplier, divisor, scale} = zhemi101Scaling(config);
    if (unitInfo.factorToTarget === 1 && Number.isInteger(multiplier) && Number.isInteger(divisor) && multiplier > 0 && divisor > 0) {
        return zhemi101FormatRational(BigInt(zhemi101Uint48Max) * BigInt(multiplier), BigInt(divisor));
    }

    return (zhemi101Uint48Max * scale * unitInfo.factorToTarget).toLocaleString("en-US", {
        maximumFractionDigits: 12,
        useGrouping: false,
    });
};

const zhemi101DenormalizeUnitSummation = (value: unknown, config: KeyValueAny): number => {
    const normalizedValue = zhemi101ToNumber(value);
    if (normalizedValue === undefined || normalizedValue < 0) {
        throw new Error(`Invalid unit_summation value: ${value}`);
    }

    const unitInfo = zhemi101UnitInfo[zhemi101ToNumber(config.unitOfMeasure) ?? -1];
    if (unitInfo === undefined) {
        throw new Error("Cannot set unit_summation because unit of measure is not known yet");
    }

    const maxUnitSummation = zhemi101Uint48Max * zhemi101Scale(config) * unitInfo.factorToTarget;
    if (normalizedValue > maxUnitSummation) {
        throw new Error(
            `unit_summation cannot exceed ${zhemi101FormatUnitSummationMax(config, unitInfo)} with the current multiplier ${zhemi101Scaling(config).multiplier} and divisor ${zhemi101Scaling(config).divisor}`,
        );
    }

    const rawValue = normalizedValue / unitInfo.factorToTarget / zhemi101Scale(config);
    const roundedRawValue = Math.round(rawValue);
    if (!Number.isFinite(rawValue) || roundedRawValue < 0 || roundedRawValue > zhemi101Uint48Max) {
        throw new Error(
            `unit_summation cannot exceed ${zhemi101FormatUnitSummationMax(config, unitInfo)} with the current multiplier ${zhemi101Scaling(config).multiplier} and divisor ${zhemi101Scaling(config).divisor}`,
        );
    }

    return roundedRawValue;
};

const zhemi101MeterKind = (config: KeyValueAny): "energy" | "gas" | "water" | undefined => {
    if (config.interfaceMode === "electricity") return "energy";
    if (config.interfaceMode === "gas") return "gas";
    if (config.interfaceMode === "water") return "water";

    const meteringDeviceType = zhemi101ToNumber(config.meteringDeviceType);
    if (meteringDeviceType !== undefined) {
        const deviceType = meteringDeviceType & 0x07;
        if (deviceType === zhemi101MeteringDeviceType.electricity) return "energy";
        if (deviceType === zhemi101MeteringDeviceType.gas) return "gas";
        if (deviceType === zhemi101MeteringDeviceType.water) return "water";
    }

    return zhemi101UnitInfo[zhemi101ToNumber(config.unitOfMeasure) ?? -1]?.kind === "energy" ? "energy" : undefined;
};

// develco specific converters
const develco = {
    fz: {
        // Some Develco devices report strange values sometimes
        // https://github.com/Koenkk/zigbee2mqtt/issues/13329
        electrical_measurement: {
            ...fz.electrical_measurement,
            convert: (model, msg, publish, options, meta) => {
                if (!Number.isNaN(msg.data.rmsVoltage) && !Number.isNaN(msg.data.rmsCurrent) && !Number.isNaN(msg.data.activePower)) {
                    return fz.electrical_measurement.convert(model, msg, publish, options, meta);
                }
            },
        } satisfies Fz.Converter<"haElectricalMeasurement", undefined, ["attributeReport", "readResponse"]>,
        metering: {
            ...fz.metering,
            convert: (model, msg, publish, options, meta) => {
                if (!Number.isNaN(msg.data.instantaneousDemand) && msg.data.currentSummDelivered !== 0) {
                    return fz.metering.convert(model, msg, publish, options, meta);
                }
            },
        } satisfies Fz.Converter<"seMetering", undefined, ["attributeReport", "readResponse"]>,
        pulse_configuration: {
            cluster: "seMetering",
            type: ["attributeReport", "readResponse"],
            convert: (model, msg, publish, options, meta) => {
                const result: KeyValue = {};
                if (msg.data.develcoPulseConfiguration !== undefined) {
                    result[utils.postfixWithEndpointName("pulse_configuration", msg, model, meta)] = msg.data.develcoPulseConfiguration;
                }

                return result;
            },
        } satisfies Fz.Converter<"seMetering", DevelcoSeMetering, ["attributeReport", "readResponse"]>,
        interface_mode: {
            cluster: "seMetering",
            type: ["attributeReport", "readResponse"],
            convert: (model, msg, publish, options, meta) => {
                const result: KeyValue = {};
                if (msg.data.develcoInterfaceMode !== undefined) {
                    result[utils.postfixWithEndpointName("interface_mode", msg, model, meta)] =
                        constants.develcoInterfaceMode[msg.data.develcoInterfaceMode] !== undefined
                            ? constants.develcoInterfaceMode[msg.data.develcoInterfaceMode]
                            : msg.data.develcoInterfaceMode;
                }
                if (msg.data.status !== undefined) {
                    result.battery_low = (msg.data.status & 2) > 0;
                    result.check_meter = (msg.data.status & 1) > 0;
                }

                return result;
            },
        } satisfies Fz.Converter<"seMetering", DevelcoSeMetering, ["attributeReport", "readResponse"]>,
        metering_zhemi101: {
            cluster: "seMetering",
            type: ["attributeReport", "readResponse"],
            convert: (model, msg, publish, options, meta) => {
                zhemi101UpdateMeterConfigFromMessage(msg, meta);
                const config = zhemi101GetMeterConfig(msg, meta);
                const data = msg.data as KeyValueAny;
                const payload: KeyValueAny = {};
                const summationFormatting = zhemi101FirstDefined(data.summaFormatting, data.summationFormatting);
                zhemi101PublishMissingMeterConfig(payload, meta, config);

                if (data.unitOfMeasure !== undefined) payload.unit_of_measure = data.unitOfMeasure;
                if (data.meteringDeviceType !== undefined) payload.metering_device_type = data.meteringDeviceType;
                if (summationFormatting !== undefined) payload.summation_formatting = summationFormatting;
                if (data.demandFormatting !== undefined) payload.demand_formatting = data.demandFormatting;
                if (data.multiplier !== undefined) payload.multiplier = data.multiplier;
                if (data.divisor !== undefined) payload.divisor = data.divisor;

                const meterKind = zhemi101MeterKind(config);
                if (data.currentSummDelivered !== undefined) {
                    const property =
                        meterKind === "energy" ? "energy" : meterKind === "gas" ? "gas" : meterKind === "water" ? "water_consumed" : undefined;
                    const value = zhemi101NormalizeMeterValue(data.currentSummDelivered, config, false);
                    if (property !== undefined && value !== undefined) payload[utils.postfixWithEndpointName(property, msg, model, meta)] = value;
                }
                if (data.currentSummReceived !== undefined && meterKind === "energy") {
                    const value = zhemi101NormalizeMeterValue(data.currentSummReceived, config, false);
                    if (value !== undefined) payload[utils.postfixWithEndpointName("produced_energy", msg, model, meta)] = value;
                }
                if (data.instantaneousDemand !== undefined) {
                    const property = meterKind === "energy" ? "power" : meterKind === "gas" || meterKind === "water" ? "flow" : undefined;
                    const value = zhemi101NormalizeMeterValue(data.instantaneousDemand, config, true);
                    if (property !== undefined && value !== undefined) payload[utils.postfixWithEndpointName(property, msg, model, meta)] = value;
                }
                if (data.status !== undefined) {
                    payload.battery_low = (data.status & 2) > 0;
                    payload.check_meter = (data.status & 1) > 0;
                }

                return payload;
            },
        } satisfies Fz.Converter<"seMetering", DevelcoSeMetering, ["attributeReport", "readResponse"]>,
        fault_status: {
            cluster: "genBinaryInput",
            type: ["attributeReport", "readResponse"],
            convert: (model, msg, publish, options, meta) => {
                const result: KeyValue = {};
                if (msg.data.reliability !== undefined) {
                    const lookup = {0: "no_fault_detected", 7: "unreliable_other", 8: "process_error"};
                    result.reliability = utils.getFromLookup(msg.data.reliability, lookup);
                }
                if (msg.data.statusFlags !== undefined) {
                    result.fault = msg.data.statusFlags === 1;
                }
                return result;
            },
        } satisfies Fz.Converter<"genBinaryInput", undefined, ["attributeReport", "readResponse"]>,
        led_control: {
            cluster: "genBasic",
            type: ["attributeReport", "readResponse"],
            convert: (model, msg, publish, options, meta) => {
                const state: KeyValue = {};

                if (msg.data.develcoLedControl !== undefined) {
                    state.led_control = utils.getFromLookup(msg.data.develcoLedControl, develcoLedControlMap);
                }

                return state;
            },
        } satisfies Fz.Converter<"genBasic", DevelcoGenBasic, ["attributeReport", "readResponse"]>,
        ias_occupancy_timeout: {
            cluster: "ssIasZone",
            type: ["attributeReport", "readResponse"],
            convert: (model, msg, publish, options, meta) => {
                const state: KeyValue = {};

                if (msg.data.develcoAlarmOffDelay !== undefined) {
                    state.occupancy_timeout = msg.data.develcoAlarmOffDelay;
                }

                return state;
            },
        } satisfies Fz.Converter<"ssIasZone", DevelcoIasZone, ["attributeReport", "readResponse"]>,
        metering_emizb132: {
            cluster: "seMetering",
            type: ["attributeReport", "readResponse"],
            convert: (model, msg, publish, options, meta) => {
                if (utils.hasAlreadyProcessedMessage(msg, model)) return;
                const payload: KeyValueAny = {};
                const multiplier = 1; // msg.endpoint.getClusterAttributeValue("seMetering", "multiplier") as number;
                const divisor = 1000; // msg.endpoint.getClusterAttributeValue("seMetering", "divisor") as number;
                const factor = multiplier && divisor ? multiplier / divisor : null;

                if (msg.data.currentSummDelivered !== undefined) {
                    const value = msg.data.currentSummDelivered;
                    if (value === 0 || value === 0xffffffffffff || Number.isNaN(value)) {
                        return;
                    }
                    const property = utils.postfixWithEndpointName("energy", msg, model, meta);
                    payload[property] = value * (factor ?? 1);
                }
                if (msg.data.currentSummReceived !== undefined) {
                    const value = msg.data.currentSummReceived;
                    const property = utils.postfixWithEndpointName("produced_energy", msg, model, meta);
                    payload[property] = value * (factor ?? 1);
                }
                return payload;
            },
        } satisfies Fz.Converter<"seMetering", undefined, ["attributeReport", "readResponse"]>,
        electrical_measurement_emizb132: {
            cluster: "haElectricalMeasurement",
            type: ["attributeReport", "readResponse"],
            convert: (model, msg, publish, options, meta) => {
                const interfaceModeLookup: Record<string, {value: number; acCurrentDivisor: number}> = {
                    norwegian_han: {value: 0x0200, acCurrentDivisor: 10},
                    norwegian_han_extra_load: {value: 0x0201, acCurrentDivisor: 10},
                    aidon_meter: {value: 0x0202, acCurrentDivisor: 10},
                    kaifa_and_kamstrup: {value: 0x0203, acCurrentDivisor: 1000},
                };
                const result = fz.electrical_measurement.convert(model, msg, publish, options, meta) as KeyValue;
                // Divisor for current depends on interface_mode, adjust converted values
                if (result && typeof result === "object") {
                    const currentMode = (meta.state?.interface_mode as string) || "norwegian_han";
                    const divisor = interfaceModeLookup[currentMode]?.acCurrentDivisor || 10;
                    const clusterDivisor = msg.endpoint.getClusterAttributeValue("haElectricalMeasurement", "acCurrentDivisor") as number;

                    if (result.current !== undefined) {
                        result.current = ((result.current as number) * clusterDivisor) / divisor;
                    }
                    if (result.current_phase_b !== undefined) {
                        result.current_phase_b = ((result.current_phase_b as number) * clusterDivisor) / divisor;
                    }
                    if (result.current_phase_c !== undefined) {
                        result.current_phase_c = ((result.current_phase_c as number) * clusterDivisor) / divisor;
                    }
                }
                return result;
            },
        } satisfies Fz.Converter<"haElectricalMeasurement", undefined, ["attributeReport", "readResponse"]>,
        ias_smoke_alarm_1_develco: {
            cluster: "ssIasZone",
            type: "commandStatusChangeNotification",
            convert: (model, msg, publish, options, meta) => {
                const zoneStatus = msg.data.zonestatus;
                return {
                    smoke: (zoneStatus & 1) > 0,
                    battery_low: (zoneStatus & (1 << 3)) > 0,
                    supervision_reports: (zoneStatus & (1 << 4)) > 0,
                    restore_reports: (zoneStatus & (1 << 5)) > 0,
                    test: (zoneStatus & (1 << 8)) > 0,
                };
            },
        } satisfies Fz.Converter<"ssIasZone", undefined, "commandStatusChangeNotification">,
        // WISZB-137 reports movement on alarm_1 and vibration on alarm_2
        wiszb137_alarms: {
            cluster: "ssIasZone",
            type: "commandStatusChangeNotification",
            convert: (model, msg, publish, options, meta) => {
                const zoneStatus = msg.data.zonestatus;
                return {
                    movement: (zoneStatus & 1) > 0,
                    vibration: (zoneStatus & (1 << 1)) > 0,
                    tamper: (zoneStatus & (1 << 2)) > 0,
                    battery_low: (zoneStatus & (1 << 3)) > 0,
                };
            },
        } satisfies Fz.Converter<"ssIasZone", undefined, "commandStatusChangeNotification">,
        wiszb137_sensitivity: {
            cluster: "ssIasZone",
            type: ["attributeReport", "readResponse"],
            convert: (model, msg, publish, options, meta) => {
                if (msg.data.currentZoneSensitivityLevel !== undefined) {
                    return {sensitivity: msg.data.currentZoneSensitivityLevel};
                }
            },
        } satisfies Fz.Converter<"ssIasZone", undefined, ["attributeReport", "readResponse"]>,
    },
    tz: {
        wiszb137_sensitivity: {
            key: ["sensitivity"],
            convertSet: async (entity, key, value, meta) => {
                const sensitivity = utils.toNumber(value, key);
                if (!Number.isInteger(sensitivity) || sensitivity < 1 || sensitivity > 15) {
                    throw new Error(`${key} must be an integer between 1 and 15, got ${value}`);
                }
                // ssIasZone is on endpoint 45, not on the default endpoint (38)
                await meta.device.getEndpoint(45).write("ssIasZone", {currentZoneSensitivityLevel: sensitivity});
                return {state: {sensitivity}};
            },
            convertGet: async (entity, key, meta) => {
                await meta.device.getEndpoint(45).read("ssIasZone", ["currentZoneSensitivityLevel"]);
            },
        } satisfies Tz.Converter,
        pulse_configuration: {
            key: ["pulse_configuration"],
            convertSet: async (entity, key, value, meta) => {
                await entity.write<"seMetering", DevelcoSeMetering>("seMetering", {develcoPulseConfiguration: value as number}, manufacturerOptions);
                return {state: {pulse_configuration: value}};
            },
            convertGet: async (entity, key, meta) => {
                await entity.read<"seMetering", DevelcoSeMetering>("seMetering", ["develcoPulseConfiguration"], manufacturerOptions);
            },
        } satisfies Tz.Converter,
        interface_mode: {
            key: ["interface_mode"],
            convertSet: async (entity, key, value, meta) => {
                const payload = {develcoInterfaceMode: utils.getKey(constants.develcoInterfaceMode, value, undefined, Number)};
                await entity.write<"seMetering", DevelcoSeMetering>("seMetering", payload, manufacturerOptions);
                return {state: {interface_mode: value}};
            },
            convertGet: async (entity, key, meta) => {
                await entity.read<"seMetering", DevelcoSeMetering>("seMetering", ["develcoInterfaceMode"], manufacturerOptions);
            },
        } satisfies Tz.Converter,
        interface_mode_zhemi101: {
            key: ["interface_mode"],
            convertSet: async (entity, key, value, meta) => {
                const payload = {develcoInterfaceMode: utils.getKey(constants.develcoInterfaceMode, value, undefined, Number)};
                await entity.write<"seMetering", DevelcoSeMetering>("seMetering", payload, manufacturerOptions);
                const cache = zhemi101MeterConfigCache.get(zhemi101MeterConfigKey(entity)) ?? {};
                zhemi101MeterConfigCache.set(zhemi101MeterConfigKey(entity), zhemi101ApplyInterfaceMode(cache, value, true));
                await zhemi101ReadMeteringConfiguration(entity);
                return {state: {interface_mode: value}};
            },
            convertGet: async (entity, key, meta) => {
                try {
                    await entity.read<"seMetering", DevelcoSeMetering>("seMetering", ["develcoInterfaceMode"], manufacturerOptions);
                } catch {
                    // Some ZHEMI101 firmware returns a manufacturer-specific response that cannot be parsed.
                }
                await zhemi101ReadMeteringConfiguration(entity);
            },
        } satisfies Tz.Converter,
        current_summation: {
            key: ["current_summation"],
            convertSet: async (entity, key, value, meta) => {
                await entity.write<"seMetering", DevelcoSeMetering>("seMetering", {develcoCurrentSummation: value as number}, manufacturerOptions);
                return {state: {current_summation: value}};
            },
        } satisfies Tz.Converter,
        unit_summation_zhemi101: {
            key: ["unit_summation"],
            convertSet: async (entity, key, value, meta) => {
                await zhemi101ReadMeteringConfiguration(entity);
                const rawSummation = zhemi101DenormalizeUnitSummation(value, zhemi101GetMeterConfigFromEntity(entity, meta));
                await entity.write<"seMetering", DevelcoSeMetering>("seMetering", {develcoCurrentSummation: rawSummation}, manufacturerOptions);
                return {state: {unit_summation: zhemi101ToNumber(value)}};
            },
        } satisfies Tz.Converter,
        led_control: {
            key: ["led_control"],
            convertSet: async (entity, key, value, meta) => {
                const ledControl = utils.getKey(develcoLedControlMap, value, value as number, Number);
                await entity.write<"genBasic", DevelcoGenBasic>("genBasic", {develcoLedControl: ledControl}, manufacturerOptions);
                return {state: {led_control: value}};
            },
            convertGet: async (entity, key, meta) => {
                await entity.read<"genBasic", DevelcoGenBasic>("genBasic", ["develcoLedControl"], manufacturerOptions);
            },
        } satisfies Tz.Converter,
        ias_occupancy_timeout: {
            key: ["occupancy_timeout"],
            convertSet: async (entity, key, value, meta) => {
                let timeoutValue = utils.toNumber(value, "occupancy_timeout");
                if (timeoutValue < 5) {
                    logger.warning(`Minimum occupancy_timeout is 5, using 5 instead of ${timeoutValue}!`, NS);
                    timeoutValue = 5;
                }
                await entity.write<"ssIasZone", DevelcoIasZone>("ssIasZone", {develcoAlarmOffDelay: timeoutValue}, manufacturerOptions);
                return {state: {occupancy_timeout: timeoutValue}};
            },
            convertGet: async (entity, key, meta) => {
                await entity.read<"ssIasZone", DevelcoIasZone>("ssIasZone", ["develcoAlarmOffDelay"], manufacturerOptions);
            },
        } satisfies Tz.Converter,
        arm_mode: {
            key: ["arm_mode"],
            convertSet: async (entity, key, value, meta) => {
                utils.assertObject(value, key);
                await tz.arm_mode.convertSet?.(entity, key, {...value, audiblenotif: value.audiblenotif ?? 1}, meta);
            },
        } satisfies Tz.Converter,
    },
};

export const definitions: DefinitionWithExtend[] = [
    {
        zigbeeModel: ["SPLZB-131"],
        model: "SPLZB-131",
        vendor: "Develco",
        description: "Power plug",
        toZigbee: [tz.on_off],
        ota: true,
        extend: [
            develcoModernExtend.addCustomClusterManuSpecificDevelcoGenBasic(),
            develcoModernExtend.readGenBasicPrimaryVersions(),
            develcoModernExtend.deviceTemperature(),
            m.electricityMeter({acFrequency: true, fzMetering: develco.fz.metering, fzElectricalMeasurement: develco.fz.electrical_measurement}),
            m.onOff({powerOnBehavior: false, configureReporting: false}),
        ],
        endpoint: (device) => {
            return {default: 2};
        },
        configure: async (device, coordinatorEndpoint) => {
            // Device also has genOnOff on endpoint 1, but that fails to setup, disable configureReporting in m.onOff above
            // and configure it for endpoint 2 here instead.
            // https://github.com/Koenkk/zigbee2mqtt/issues/29548
            await reporting.onOff(device.getEndpoint(2));
        },
    },
    {
        zigbeeModel: ["SPLZB-132"],
        model: "SPLZB-132",
        vendor: "Develco",
        description: "Power plug",
        ota: true,
        extend: [
            develcoModernExtend.addCustomClusterManuSpecificDevelcoGenBasic(),
            develcoModernExtend.readGenBasicPrimaryVersions(),
            develcoModernExtend.deviceTemperature(),
            m.electricityMeter({acFrequency: true, fzMetering: develco.fz.metering, fzElectricalMeasurement: develco.fz.electrical_measurement}),
            m.onOff({powerOnBehavior: false}),
        ],
        endpoint: (device) => {
            return {default: 2};
        },
    },
    {
        zigbeeModel: ["SPLZB-134"],
        model: "SPLZB-134",
        vendor: "Develco",
        description: "Power plug (type G)",
        ota: true,
        extend: [
            develcoModernExtend.addCustomClusterManuSpecificDevelcoGenBasic(),
            develcoModernExtend.readGenBasicPrimaryVersions(),
            develcoModernExtend.deviceTemperature(),
            m.electricityMeter({acFrequency: true, fzMetering: develco.fz.metering, fzElectricalMeasurement: develco.fz.electrical_measurement}),
            m.onOff(),
        ],
        endpoint: (device) => {
            return {default: 2};
        },
    },
    {
        zigbeeModel: ["SPLZB-137"],
        model: "SPLZB-137",
        vendor: "Develco",
        description: "Power plug",
        toZigbee: [tz.on_off],
        ota: true,
        extend: [
            develcoModernExtend.addCustomClusterManuSpecificDevelcoGenBasic(),
            develcoModernExtend.readGenBasicPrimaryVersions(),
            m.electricityMeter({acFrequency: true, fzMetering: develco.fz.metering, fzElectricalMeasurement: develco.fz.electrical_measurement}),
            m.onOff({powerOnBehavior: false, configureReporting: false}),
        ],
        endpoint: (device) => {
            return {default: 2};
        },
        configure: async (device, coordinatorEndpoint) => {
            // Device also has genOnOff on endpoint 1, but that fails to setup, disable configureReporting in m.onOff above
            // and configure it for endpoint 2 here instead.
            // https://github.com/Koenkk/zigbee2mqtt/issues/29548
            await reporting.onOff(device.getEndpoint(2));
        },
    },
    {
        zigbeeModel: ["SMRZB-143"],
        model: "SMRZB-143",
        vendor: "Develco",
        description: "Smart cable",
        extend: [
            develcoModernExtend.addCustomClusterManuSpecificDevelcoGenBasic(),
            develcoModernExtend.readGenBasicPrimaryVersions(),
            develcoModernExtend.deviceTemperature(),
            m.electricityMeter({acFrequency: true, fzMetering: develco.fz.metering, fzElectricalMeasurement: develco.fz.electrical_measurement}),
            m.onOff(),
        ],
        endpoint: (device) => {
            return {default: 2};
        },
    },
    {
        zigbeeModel: ["EMIZB-132"],
        model: "EMIZB-132",
        vendor: "Develco",
        description: "Wattle AMS HAN power-meter sensor",
        version: "0.0.2",
        ota: true,
        extend: [
            develcoModernExtend.addCustomDevelcoSeMeteringCluster(),
            develcoModernExtend.addCustomClusterManuSpecificDevelcoGenBasic(),
            develcoModernExtend.readGenBasicPrimaryVersions(),
            m.quirkAddEndpointCluster({
                endpointID: 2,
                inputClusters: ["haElectricalMeasurement"],
            }),
            m.numeric<"haElectricalMeasurement", undefined>({
                name: "power",
                cluster: "haElectricalMeasurement",
                attribute: "totalActivePower",
                description: "Total active power.",
                unit: "W",
                access: "STATE_GET",
                reporting: {min: 5, max: "1_HOUR", change: 1},
            }),
            m.numeric<"haElectricalMeasurement", undefined>({
                name: "power_reactive",
                cluster: "haElectricalMeasurement",
                attribute: "totalReactivePower",
                description: "Total reactive power.",
                unit: "VAr",
                access: "STATE_GET",
                reporting: {min: 5, max: "1_HOUR", change: 1},
            }),
            m.enumLookup<"seMetering", DevelcoSeMetering>({
                name: "interface_mode",
                cluster: "seMetering",
                attribute: "develcoInterfaceMode",
                description: "Specifies the configuration of the external HAN port interface.",
                entityCategory: "config",
                access: "ALL",
                lookup: {
                    norwegian_han: 0x0200,
                    norwegian_han_extra_load: 0x0201,
                    aidon_meter: 0x0202,
                    kaifa_and_kamstrup: 0x0203,
                },
                zigbeeCommandOptions: {manufacturerCode: Zcl.ManufacturerCode.DEVELCO},
            }),
            m.electricityMeter({
                power: false,
                voltage: {divisor: 10},
                current: {divisor: 10},
                threePhase: true,
                energy: {divisor: 1000, multiplier: 1},
                producedEnergy: {divisor: 1000, multiplier: 1},
                fzMetering: develco.fz.metering_emizb132,
                fzElectricalMeasurement: develco.fz.electrical_measurement_emizb132,
            }),
        ],
    },
    {
        zigbeeModel: ["SMSZB-120", "GWA1512_SmokeSensor"],
        model: "SMSZB-120",
        vendor: "Develco",
        version: "0.0.1",
        description: "Smoke detector with siren",
        whiteLabel: [
            {vendor: "Frient", model: "94430", description: "Smart Intelligent Smoke Alarm"},
            {vendor: "Cavius", model: "2103", description: "RF SMOKE ALARM, 5 YEAR 65MM"},
        ],
        ota: true,
        extend: [
            develcoModernExtend.addCustomClusterManuSpecificDevelcoGenBasic(),
            develcoModernExtend.readGenBasicPrimaryVersions(),
            develcoModernExtend.faultStatus(),
            develcoModernExtend.temperature(),
            m.battery({
                voltageToPercentage: {min: 2500, max: 3000},
                percentage: true,
                voltage: true,
                lowStatus: false,
                voltageReporting: true,
                percentageReporting: false,
            }),
            m.iasZoneAlarm({
                zoneType: "smoke",
                zoneAttributes: ["alarm_1", "battery_low", "supervision_reports", "restore_reports", "test"],
            }),
            m.iasWarning({reversePayload: true, maxDuration: {min: 0, max: 600}}),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(35);

            // Device supports only 4 binds (otherwise you get TABLE_FULL error)
            // https://github.com/Koenkk/zigbee2mqtt/issues/23684
            //
            // Bindings of non-reportable clusters have been removed.

            await reporting.bind(endpoint, coordinatorEndpoint, ["genBinaryInput"]);
            await endpoint.read("ssIasZone", ["iasCieAddr", "zoneState", "zoneId"]);
            await endpoint.read("genBinaryInput", ["reliability", "statusFlags"]);
            await endpoint.read("ssIasWd", ["maxDuration"]);
        },
        endpoint: (device) => {
            return {default: 35};
        },
    },
    {
        zigbeeModel: ["SPLZB-141"],
        model: "SPLZB-141",
        vendor: "Develco",
        description: "Power plug",
        toZigbee: [tz.on_off],
        ota: true,
        extend: [
            develcoModernExtend.addCustomClusterManuSpecificDevelcoGenBasic(),
            develcoModernExtend.readGenBasicPrimaryVersions(),
            m.electricityMeter({acFrequency: true, fzMetering: develco.fz.metering, fzElectricalMeasurement: develco.fz.electrical_measurement}),
            m.onOff({powerOnBehavior: false, configureReporting: false}),
        ],
        endpoint: (device) => {
            return {default: 2};
        },
        configure: async (device, coordinatorEndpoint) => {
            // Device also has genOnOff on endpoint 1, but that fails to setup, disable configureReporting in m.onOff above
            // and configure it for endpoint 2 here instead.
            // https://github.com/Koenkk/zigbee2mqtt/issues/29548
            await reporting.onOff(device.getEndpoint(2));
        },
    },
    {
        zigbeeModel: ["HESZB-120"],
        model: "HESZB-120",
        vendor: "Develco",
        description: "Fire detector with siren",
        whiteLabel: [{vendor: "Frient", model: "94431", description: "Smart Intelligent Heat Alarm"}],
        ota: true,
        extend: [
            develcoModernExtend.addCustomClusterManuSpecificDevelcoGenBasic(),
            develcoModernExtend.readGenBasicPrimaryVersions(),
            develcoModernExtend.faultStatus(),
            develcoModernExtend.temperature(),
            m.battery({
                voltageToPercentage: {min: 2500, max: 3000},
                percentage: true,
                voltage: true,
                lowStatus: false,
                voltageReporting: true,
                percentageReporting: false,
            }),
            m.iasZoneAlarm({
                zoneType: "smoke",
                zoneAttributes: ["alarm_1", "battery_low", "supervision_reports", "restore_reports", "test"],
                zoneStatusReporting: true,
            }),
            m.iasWarning({reversePayload: true, maxDuration: {min: 0, max: 600}}),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(35);

            // Device supports only 4 binds (otherwise you get TABLE_FULL error)
            // https://github.com/Koenkk/zigbee2mqtt/issues/23684
            //
            // Bindings of non-reportable clusters have been removed.

            await endpoint.read("ssIasZone", ["iasCieAddr", "zoneState", "zoneId"]);
            await endpoint.read("genBinaryInput", ["reliability", "statusFlags"]);
            await endpoint.read("ssIasWd", ["maxDuration"]);
        },
        endpoint: (device) => {
            return {default: 35};
        },
    },
    {
        zigbeeModel: ["WISZB-120"],
        model: "WISZB-120",
        vendor: "Develco",
        description: "Window sensor",
        fromZigbee: [fz.ias_contact_alarm_1],
        toZigbee: [],
        exposes: [e.contact(), e.battery_low(), e.tamper()],
        ota: true,
        endpoint: (device) => {
            return {default: 35};
        },
        extend: [
            develcoModernExtend.addCustomClusterManuSpecificDevelcoGenBasic(),
            develcoModernExtend.readGenBasicPrimaryVersions(),
            develcoModernExtend.temperature(), // TODO: ep 38
            m.battery({
                percentage: true,
                voltage: true,
                lowStatus: false,
                voltageReporting: true,
                percentageReporting: true,
            }),
        ],
    },
    {
        zigbeeModel: ["WISZB-121"],
        model: "WISZB-121",
        vendor: "Develco",
        description: "Window sensor",
        fromZigbee: [fz.ias_contact_alarm_1],
        toZigbee: [],
        exposes: [e.contact(), e.battery_low(), e.tamper()],
        ota: true,
        endpoint: (device) => {
            return {default: 35};
        },
        extend: [
            develcoModernExtend.addCustomClusterManuSpecificDevelcoGenBasic(),
            develcoModernExtend.readGenBasicPrimaryVersions(),
            m.battery({
                voltageToPercentage: {min: 2500, max: 3000},
                percentage: true,
                voltage: true,
                lowStatus: false,
                voltageReporting: true,
                percentageReporting: false,
            }),
        ],
    },
    {
        zigbeeModel: ["WISZB-134"],
        model: "WISZB-134",
        vendor: "Develco",
        description: "Window/door sensor",
        ota: true,
        endpoint: () => ({default: 35}),
        extend: [
            develcoModernExtend.addCustomClusterManuSpecificDevelcoGenBasic(),
            develcoModernExtend.readGenBasicPrimaryVersions(),
            m.iasZoneAlarm({zoneType: "contact", zoneAttributes: ["alarm_1", "battery_low", "tamper"]}),
            m.battery({
                voltageToPercentage: "3V_2100",
                percentage: true,
                voltage: true,
                lowStatus: false,
                voltageReporting: true,
                percentageReporting: false,
            }),
        ],
    },
    {
        zigbeeModel: ["WISZB-137"],
        model: "WISZB-137",
        vendor: "Develco",
        description: "Vibration sensor",
        fromZigbee: [develco.fz.wiszb137_alarms, develco.fz.wiszb137_sensitivity],
        toZigbee: [develco.tz.wiszb137_sensitivity],
        exposes: [
            e.battery_low(),
            e.vibration(),
            e.binary("movement", ea.STATE, true, false).withDescription("Indicates whether the device detected movement"),
            e.tamper(),
            e
                .numeric("sensitivity", ea.ALL)
                .withValueMin(1)
                .withValueMax(15)
                .withValueStep(1)
                // The device is battery powered and may be asleep, in which case the write times out
                .withDescription("Vibration sensitivity level. Shake the device right before changing this.")
                .withCategory("config"),
        ],
        endpoint: (device) => {
            return {default: 38};
        },
        extend: [
            develcoModernExtend.addCustomClusterManuSpecificDevelcoGenBasic(),
            develcoModernExtend.readGenBasicPrimaryVersions(),
            develcoModernExtend.temperature(),
            m.battery({
                voltageToPercentage: "3V_2100",
                percentage: true,
                voltage: true,
                lowStatus: false,
                voltageReporting: true,
                percentageReporting: false,
            }),
        ],
    },
    {
        zigbeeModel: ["WISZB-138", "GWA1513_WindowSensor"],
        model: "WISZB-138",
        vendor: "Develco",
        description: "Window sensor",
        fromZigbee: [fz.ias_contact_alarm_1],
        toZigbee: [],
        exposes: [e.contact(), e.battery_low()],
        endpoint: (device) => {
            return {default: 35};
        },
        extend: [
            develcoModernExtend.addCustomClusterManuSpecificDevelcoGenBasic(),
            develcoModernExtend.readGenBasicPrimaryVersions(),
            develcoModernExtend.temperature(),
            m.battery({
                voltageToPercentage: {min: 2500, max: 3000},
                percentage: true,
                voltage: true,
                lowStatus: false,
                voltageReporting: true,
                percentageReporting: false,
            }),
        ],
    },
    {
        zigbeeModel: ["MOSZB-130"],
        model: "MOSZB-130",
        vendor: "Develco",
        description: "Motion sensor",
        fromZigbee: [fz.ias_occupancy_alarm_1],
        toZigbee: [],
        exposes: [e.occupancy(), e.battery_low(), e.tamper()],
    },
    {
        zigbeeModel: ["MOSZB-140", "GWA1511_MotionSensor"],
        model: "MOSZB-140",
        vendor: "Develco",
        description: "Motion sensor",
        fromZigbee: [fz.ias_occupancy_alarm_1, develco.fz.led_control, develco.fz.ias_occupancy_timeout],
        toZigbee: [develco.tz.led_control, develco.tz.ias_occupancy_timeout],
        exposes: (device, options) => {
            const dynExposes = [];
            dynExposes.push(e.occupancy());
            if (utils.isDummyDevice(device) || Number(device.softwareBuildID?.split(".")[0]) >= 3) {
                dynExposes.push(e.numeric("occupancy_timeout", ea.ALL).withUnit("s").withValueMin(5).withValueMax(65535));
            }
            dynExposes.push(e.tamper());
            dynExposes.push(e.battery_low());
            if (utils.isDummyDevice(device) || Number(device?.softwareBuildID?.split(".")[0]) >= 4) {
                dynExposes.push(
                    e.enum("led_control", ea.ALL, ["off", "fault_only", "motion_only", "both"]).withDescription("Control LED indicator usage."),
                );
            }
            return dynExposes;
        },
        ota: true,
        endpoint: (device) => {
            return {default: 35};
        },
        extend: [
            develcoModernExtend.addCustomClusterManuSpecificDevelcoGenBasic(),
            develcoModernExtend.addCustomClusterManuSpecificDevelcoIasZone(),
            develcoModernExtend.readGenBasicPrimaryVersions(),
            // Prevent excessive reports
            // https://github.com/Koenkk/zigbee-herdsman-converters/pull/10081
            develcoModernExtend.temperature({reporting: {min: 60, max: 3600, change: 100}}),
            m.illuminance({reporting: {min: 300, max: 3600, change: 100}}),
            m.battery({
                voltageToPercentage: {min: 2500, max: 3000},
                percentage: true,
                voltage: true,
                lowStatus: false,
                voltageReporting: true,
                percentageReporting: false,
            }),
        ],
        configure: async (device, coordinatorEndpoint) => {
            // zigbee2mqtt#14277 some features are not available on older firmwares
            // modernExtend's readGenBasicPrimaryVersions is called before this one, should be fine
            const endpoint35 = device.getEndpoint(35);
            if (Number(device?.softwareBuildID?.split(".")[0]) >= 3) {
                await endpoint35.read<"ssIasZone", DevelcoIasZone>("ssIasZone", ["develcoAlarmOffDelay"], manufacturerOptions);
            }
            if (Number(device?.softwareBuildID?.split(".")[0]) >= 4) {
                await endpoint35.read<"genBasic", DevelcoGenBasic>("genBasic", ["develcoLedControl"], manufacturerOptions);
            }
        },
    },
    {
        zigbeeModel: ["MOSZB-141"],
        model: "MOSZB-141",
        vendor: "Develco",
        description: "Motion sensor",
        extend: [
            develcoModernExtend.addCustomClusterManuSpecificDevelcoGenBasic(),
            develcoModernExtend.readGenBasicPrimaryVersions(),
            m.iasZoneAlarm({zoneType: "occupancy", zoneAttributes: ["alarm_1", "battery_low"]}),
        ],
    },
    {
        zigbeeModel: ["ZHOT201", "ZHOT101 - ZigBee Occupancy, Temperature & Light Sensor"],
        model: "ZHOT201",
        vendor: "Develco",
        description: "Motion, temperature and illuminance sensor",
        fromZigbee: [
            {
                // Device sends a truncated (3 byte) zone status change notification which zigbee-herdsman can't parse
                cluster: "ssIasZone",
                type: ["raw"],
                convert: (model, msg, publish, options, meta) => {
                    const data = msg.data;
                    if (data.length !== 6 || data[2] !== 0x00) return;
                    const zoneStatus = data.readUInt16LE(3);
                    return {tamper: (zoneStatus & 0x04) > 0, battery_low: (zoneStatus & 0x08) > 0};
                },
            } satisfies Fz.Converter<"ssIasZone", undefined, ["raw"]>,
        ],
        extend: [
            m.occupancy({pirConfig: ["otu_delay", "uto_delay", "uto_threshold"]}),
            m.temperature(),
            m.illuminance(),
            m.iasZoneAlarm({zoneType: "generic", zoneAttributes: ["tamper", "battery_low"]}),
        ],
    },
    {
        whiteLabel: [{vendor: "Frient", model: "MOSZB-153", description: "Motion Sensor 2 Pet"}],
        zigbeeModel: ["MOSZB-153"],
        model: "MOSZB-153",
        vendor: "Develco",
        description: "Motion sensor 2 pet",
        fromZigbee: [develco.fz.led_control, develco.fz.ias_occupancy_timeout],
        toZigbee: [develco.tz.led_control, develco.tz.ias_occupancy_timeout],
        exposes: (device, options) => {
            const dynExposes = [];
            if (utils.isDummyDevice(device) || Number(device?.softwareBuildID?.split(".")[0]) >= 2) {
                dynExposes.push(e.numeric("occupancy_timeout", ea.ALL).withUnit("s").withValueMin(5).withValueMax(65535));
                dynExposes.push(
                    e.enum("led_control", ea.ALL, ["off", "fault_only", "motion_only", "both"]).withDescription("Control LED indicator usage."),
                );
            }
            return dynExposes;
        },
        ota: true,
        endpoint: (device) => {
            return {default: 35};
        },
        extend: [
            develcoModernExtend.addCustomClusterManuSpecificDevelcoGenBasic(),
            develcoModernExtend.addCustomClusterManuSpecificDevelcoIasZone(),
            develcoModernExtend.readGenBasicPrimaryVersions(),
            develcoModernExtend.temperature(),
            m.illuminance({reporting: {min: 60, max: 3600, change: 500}}),
            m.battery({
                voltageToPercentage: {min: 2500, max: 3000},
                percentage: true,
                voltage: true,
                lowStatus: false,
                voltageReporting: true,
                percentageReporting: false,
            }),
            m.iasZoneAlarm({zoneType: "occupancy", zoneAttributes: ["alarm_1"]}),
        ],
        configure: async (device, coordinatorEndpoint) => {
            if (device?.softwareBuildID && Number(device.softwareBuildID.split(".")[0]) >= 2) {
                const endpoint35 = device.getEndpoint(35);
                await endpoint35.read<"ssIasZone", DevelcoIasZone>("ssIasZone", ["develcoAlarmOffDelay"], manufacturerOptions);
                await endpoint35.read<"genBasic", DevelcoGenBasic>("genBasic", ["develcoLedControl"], manufacturerOptions);
            }
        },
    },
    {
        whiteLabel: [{vendor: "Frient", model: "HMSZB-120", description: "Temperature & humidity sensor", fingerprint: [{modelID: "HMSZB-120"}]}],
        zigbeeModel: ["HMSZB-110", "HMSZB-120"],
        model: "HMSZB-110",
        vendor: "Develco",
        description: "Temperature & humidity sensor",
        ota: true,
        endpoint: (device) => {
            return {default: 38};
        },
        extend: [
            develcoModernExtend.addCustomClusterManuSpecificDevelcoGenBasic(),
            develcoModernExtend.readGenBasicPrimaryVersions(),
            develcoModernExtend.temperature(),
            m.humidity(),
            m.battery({
                voltageToPercentage: {min: 2500, max: 3200},
                percentage: true,
                voltage: true,
                lowStatus: false,
                voltageReporting: true,
                percentageReporting: false,
            }),
            develcoModernExtend.batteryLowAA(),
        ],
    },
    {
        zigbeeModel: ["ZHEMI101"],
        model: "ZHEMI101",
        vendor: "Develco",
        description: "Energy/gas/water meter interface",
        version: "0.0.1",
        fromZigbee: [develco.fz.metering_zhemi101, develco.fz.pulse_configuration, develco.fz.interface_mode],
        toZigbee: [develco.tz.pulse_configuration, develco.tz.interface_mode_zhemi101, develco.tz.unit_summation_zhemi101],
        endpoint: (device) => {
            return {default: 2};
        },
        extend: [
            develcoModernExtend.addCustomClusterManuSpecificDevelcoGenBasic(),
            develcoModernExtend.readGenBasicPrimaryVersions(),
            develcoModernExtend.addCustomDevelcoSeMeteringCluster(),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(2);
            await reporting.bind(endpoint, coordinatorEndpoint, ["seMetering"]);
            await reporting.instantaneousDemand(endpoint);
            await reporting.readMeteringMultiplierDivisor(endpoint);
            await zhemi101ReadMeteringConfiguration(endpoint);
        },
        exposes: [
            e.energy().withDescription("Normalized cumulative energy. Source units such as kWh or BTU are converted to kWh."),
            e.produced_energy().withDescription("Normalized produced energy, when reported by the meter."),
            e.power().withDescription("Normalized instantaneous demand. Source units such as kW or BTU/h are converted to W."),
            e
                .numeric("gas", ea.STATE)
                .withUnit("m³")
                .withDescription("Normalized cumulative gas volume. Source units are converted to cubic meters."),
            e
                .numeric("water_consumed", ea.STATE)
                .withUnit("m³")
                .withDescription("Normalized cumulative water volume. Source units are converted to cubic meters."),
            e
                .numeric("flow", ea.STATE)
                .withUnit("m³/h")
                .withDescription("Normalized volume flow rate for gas or water. Source units are converted to cubic meters per hour."),
            e.battery_low(),
            e.numeric("unit_of_measure", ea.STATE).withDescription("Raw ZigBee Smart Energy UnitOfMeasure attribute."),
            e.numeric("metering_device_type", ea.STATE).withDescription("Raw ZigBee Smart Energy MeteringDeviceType attribute."),
            e.numeric("summation_formatting", ea.STATE).withDescription("Raw ZigBee Smart Energy SummationFormatting attribute."),
            e.numeric("demand_formatting", ea.STATE).withDescription("Raw ZigBee Smart Energy DemandFormatting attribute."),
            e.numeric("multiplier", ea.STATE).withDescription("Raw ZigBee Smart Energy Multiplier attribute."),
            e.numeric("divisor", ea.STATE).withDescription("Raw ZigBee Smart Energy Divisor attribute."),
            e
                .numeric("pulse_configuration", ea.ALL)
                .withValueMin(0)
                .withValueMax(65535)
                .withDescription("Pulses per unit. Default 1000 imp/kWh for electricity. Range 0 to 65535"),
            e
                .enum("interface_mode", ea.ALL, ["electricity", "gas", "water", "kamstrup-kmp", "linky", "IEC62056-21", "DSMR-2.3", "DSMR-4.0"])
                .withDescription("Operating mode/probe"),
            e
                .numeric("unit_summation", ea.SET)
                .withDescription("Sets the meter summation in the normalized published unit: kWh for energy meters and m³ for gas/water meters.")
                .withValueMin(0)
                .withValueMax(zhemi101UnitSummationUiMax),
            e.binary("check_meter", ea.STATE, true, false).withDescription("Is true if communication problem with meter is experienced"),
        ],
    },
    {
        zigbeeModel: ["SMRZB-332"],
        model: "SMRZB-332",
        vendor: "Develco",
        description: "Smart relay DIN",
        fromZigbee: [fz.on_off, develco.fz.metering],
        toZigbee: [tz.on_off],
        exposes: [e.power(), e.energy(), e.switch()],
        endpoint: (device) => {
            return {default: 2};
        },
        extend: [develcoModernExtend.addCustomClusterManuSpecificDevelcoGenBasic(), develcoModernExtend.readGenBasicPrimaryVersions()],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(2);
            await reporting.bind(endpoint, coordinatorEndpoint, ["seMetering"]);
            await reporting.instantaneousDemand(endpoint);
            await reporting.readMeteringMultiplierDivisor(endpoint);
        },
    },
    {
        zigbeeModel: ["FLSZB-110"],
        model: "FLSZB-110",
        vendor: "Develco",
        description: "Flood alarm device ",
        fromZigbee: [fz.ias_water_leak_alarm_1],
        toZigbee: [],
        ota: true,
        exposes: [e.battery_low(), e.tamper(), e.water_leak()],
        endpoint: (device) => {
            return {default: 35};
        },
        extend: [
            develcoModernExtend.addCustomClusterManuSpecificDevelcoGenBasic(),
            develcoModernExtend.readGenBasicPrimaryVersions(),
            develcoModernExtend.temperature(), // TODO: ep 38
            m.battery({
                voltageToPercentage: {min: 2800, max: 3000},
                percentage: true,
                voltage: true,
                lowStatus: false,
                voltageReporting: true,
                percentageReporting: false,
            }),
        ],
    },
    {
        zigbeeModel: ["AQSZB-110"],
        model: "AQSZB-110",
        vendor: "Develco",
        description: "Air quality sensor",
        ota: true,
        endpoint: (device) => {
            return {default: 38};
        },
        extend: [
            develcoModernExtend.addCustomClusterManuSpecificDevelcoGenBasic(),
            develcoModernExtend.addCustomClusterManuSpecificDevelcoAirQuality(),
            develcoModernExtend.readGenBasicPrimaryVersions(),
            develcoModernExtend.voc({maxPpb: 60000}),
            develcoModernExtend.airQuality(),
            develcoModernExtend.temperature(),
            m.humidity(),
            m.battery({
                voltageToPercentage: {min: 2500, max: 3000},
                percentage: true,
                voltage: true,
                lowStatus: false,
                voltageReporting: true,
                percentageReporting: false,
            }),
            develcoModernExtend.batteryLowAA(),
        ],
    },
    {
        zigbeeModel: ["SIRZB-110"],
        model: "SIRZB-110",
        vendor: "Develco",
        description: "Customizable siren",
        extend: [
            develcoModernExtend.addCustomClusterManuSpecificDevelcoGenBasic(),
            develcoModernExtend.readGenBasicPrimaryVersions(),
            develcoModernExtend.temperature(),
            m.battery({
                voltageToPercentage: {min: 2500, max: 3000},
                percentage: true,
                voltage: true,
                lowStatus: false,
                voltageReporting: true,
                percentageReporting: false,
            }),
            m.iasZoneAlarm({
                zoneType: "smoke",
                zoneAttributes: ["alarm_1", "battery_low", "supervision_reports", "restore_reports", "test"],
                zoneStatusReporting: true,
            }),
            m.iasWarning({reversePayload: true, maxDuration: {min: 0, max: 900}}),
            {
                exposes: [e.squawk()],
                toZigbee: [tz.squawk],
                isModernExtend: true,
            },
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(43);
            await reporting.bind(endpoint, coordinatorEndpoint, ["ssIasZone", "ssIasWd", "genBasic"]);
            await endpoint.read("ssIasZone", ["iasCieAddr", "zoneState", "zoneId"]);
            await endpoint.read("ssIasWd", ["maxDuration"]);

            const endpoint2 = device.getEndpoint(1);
            await reporting.bind(endpoint2, coordinatorEndpoint, ["genOnOff"]);
        },
        endpoint: (device) => {
            return {default: 43};
        },
    },
    {
        zigbeeModel: ["SIRZB-111"],
        model: "SIRZB-111",
        vendor: "Develco",
        description: "Customizable siren",
        extend: [
            develcoModernExtend.addCustomClusterManuSpecificDevelcoGenBasic(),
            develcoModernExtend.readGenBasicPrimaryVersions(),
            m.battery({
                voltageToPercentage: {min: 2500, max: 3000},
                percentage: true,
                voltage: true,
                lowStatus: false,
                voltageReporting: true,
                percentageReporting: false,
            }),
            m.iasZoneAlarm({
                zoneType: "smoke",
                zoneAttributes: ["alarm_1", "battery_low", "supervision_reports", "restore_reports", "test"],
                zoneStatusReporting: true,
            }),
            m.iasWarning({reversePayload: true, maxDuration: {min: 0, max: 900}}),
            {
                exposes: [e.squawk()],
                toZigbee: [tz.squawk],
                isModernExtend: true,
            },
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(43);
            await reporting.bind(endpoint, coordinatorEndpoint, ["ssIasZone", "ssIasWd", "genBasic"]);
            await endpoint.read("ssIasZone", ["iasCieAddr", "zoneState", "zoneId"]);
            await endpoint.read("ssIasWd", ["maxDuration"]);

            const endpoint2 = device.getEndpoint(1);
            await reporting.bind(endpoint2, coordinatorEndpoint, ["genOnOff"]);
        },
        endpoint: (device) => {
            return {default: 43};
        },
    },
    {
        zigbeeModel: ["KEPZB-110"],
        model: "KEYZB-110",
        vendor: "Develco",
        description: "Keypad",
        version: "0.0.1",
        whiteLabel: [{vendor: "Frient", model: "KEPZB-110"}],
        fromZigbee: [
            fz.command_arm_with_transaction,
            fz.command_emergency,
            fz.ias_no_alarm,
            fz.ignore_iaszone_attreport,
            fz.ignore_iasace_commandgetpanelstatus,
        ],
        toZigbee: [develco.tz.arm_mode],
        exposes: [
            e.battery_low(),
            e.tamper(),
            e.text("action_code", ea.STATE).withDescription("Pin code introduced."),
            e.numeric("action_transaction", ea.STATE).withDescription("Last action transaction number."),
            e.text("action_zone", ea.STATE).withDescription("Alarm zone. Default value 23"),
            e.action(["disarm", "arm_day_zones", "arm_night_zones", "arm_all_zones", "exit_delay", "emergency"]),
        ],
        ota: true,
        extend: [
            develcoModernExtend.addCustomClusterManuSpecificDevelcoGenBasic(),
            develcoModernExtend.readGenBasicPrimaryVersions(),
            m.battery({
                percentage: true,
                voltage: true,
                lowStatus: false,
                voltageReporting: true,
                percentageReporting: true,
            }),
            m.iasGetPanelStatusResponse({audiblenotif: 1}),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(44);
            const clusters = ["ssIasZone", "ssIasAce", "genIdentify"];
            await reporting.bind(endpoint, coordinatorEndpoint, clusters);
        },
        endpoint: (device) => {
            return {default: 44};
        },
    },
    {
        zigbeeModel: ["IOMZB-110"],
        model: "IOMZB-110",
        vendor: "Develco",
        description: "IO module",
        meta: {multiEndpoint: true},
        extend: [
            develcoModernExtend.addCustomClusterManuSpecificDevelcoGenBasic(),
            develcoModernExtend.readGenBasicPrimaryVersions(),
            m.deviceEndpoints({
                endpoints: {l1: 112, l2: 113, l3: 114, l4: 115, l11: 116, l12: 117},
            }),

            ...["l1", "l2", "l3", "l4"].map((ep, i) =>
                m.binary({
                    name: "input",
                    cluster: "genBinaryInput",
                    attribute: "presentValue",
                    description: `State of input ${i + 1}`,
                    access: "STATE_GET",
                    endpointName: ep,
                    valueOn: ["ON", 1],
                    valueOff: ["OFF", 0],
                    reporting: {
                        min: 0,
                        max: "1_HOUR",
                        change: null,
                    },
                }),
            ),
            m.onOff({
                powerOnBehavior: false,
                endpointNames: ["l11", "l12"],
            }),
            develcoModernExtend.customPulseTrigger({
                endpointNames: ["l11", "l12"],
            }),
        ],
    },
    {
        zigbeeModel: ["SBTZB-110"],
        model: "SBTZB-110",
        vendor: "Develco",
        description: "Smart button",
        fromZigbee: [fz.ewelink_action],
        toZigbee: [],
        ota: true,
        exposes: [e.action(["single"])],
        extend: [
            develcoModernExtend.addCustomClusterManuSpecificDevelcoGenBasic(),
            develcoModernExtend.readGenBasicPrimaryVersions(),
            m.battery({
                voltageToPercentage: {min: 2200, max: 3000},
                percentage: true,
                voltage: true,
                lowStatus: false,
                voltageReporting: true,
                percentageReporting: false,
            }),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(32);
            await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff", "genIdentify"]);
        },
        endpoint: (device) => {
            return {default: 32};
        },
    },
    {
        zigbeeModel: ["Co019"],
        model: "Co019",
        vendor: "Develco",
        description: "Smart relay 16A",
        whiteLabel: [{vendor: "Futurehome", model: "FH9047"}],
        ota: true,
        extend: [m.onOff({powerOnBehavior: false}), m.electricityMeter()],
    },
    {
        zigbeeModel: ["REXZB-111"],
        model: "REXZB-111",
        vendor: "Develco",
        description: "Range extender with backup battery",
        whiteLabel: [{vendor: "Frient", model: "REXZB-111"}],
        ota: true,
        endpoint: (device) => {
            return {default: 37};
        },
        extend: [
            develcoModernExtend.addCustomClusterManuSpecificDevelcoGenBasic(),
            develcoModernExtend.addCustomClusterManuSpecificDevelcoIasZone(),
            develcoModernExtend.readGenBasicPrimaryVersions(),
            m.battery({
                voltage: true,
                voltageReporting: true,
                voltageReportingConfig: {min: "1_HOUR", max: "MAX", change: 10},
                voltageToPercentage: {min: 3450, max: 4100},
                percentage: true,
                percentageReporting: false,
                lowStatus: false,
            }),
            m.iasZoneAlarm({
                zoneType: "generic",
                zoneAttributes: ["battery_low", "battery_defect"],
            }),
            develcoModernExtend.acConnected(),
            develcoModernExtend.ledControl(),
            develcoModernExtend.txPower(),
            develcoModernExtend.zoneStatusInterval(),
            m.identify(),
        ],
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(37);

            // Bind clusters
            await reporting.bind(endpoint, coordinatorEndpoint, ["genPowerCfg", "ssIasZone", "genBasic", "genIdentify"]);

            // Configure battery reporting
            await reporting.batteryVoltage(endpoint, {min: 3600, max: constants.repInterval.MAX, change: 10});

            // Read initial zone status to populate ac_connected state
            try {
                await endpoint.read("ssIasZone", ["zoneStatus"]);
            } catch {
                // Device may be sleeping, will be read on next wake
            }
        },
    },
];
