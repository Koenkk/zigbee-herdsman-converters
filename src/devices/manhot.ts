import {Zcl} from "zigbee-herdsman";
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
    signedInt32MilliToValue,
    toUInt16LEBytes,
    toUInt32LEBytes,
    utcToDeviceLocal2000Seconds,
    withConditionalExpose,
    YEAR_2000_IN_UTC,
} from "../lib/sonoff";
import * as tuya from "../lib/tuya";
import type {DefinitionExposesFunction, DefinitionWithExtend, Fz, KeyValueAny, ModernExtend, Publish, Tz, Zh} from "../lib/types";
import * as utils from "../lib/utils";

const e = exposes.presets;
const ea = exposes.access;
const te = tuya.exposes;
const NS = "zhc:manhot";
const defaultResponseOptions = {disableDefaultResponse: false};

/**
 * Local custom-cluster contract for the Manhot ZBC-ZB1GSP.
 * This intentionally lives in manhot.ts instead of importing SONOFF device types.
 */
interface ManhotZBCZB1GSP {
    attributes: {
        networkLed: number;
        faultCode: number;
        limitsOfThresholdValue: string;
        acCurrentCurrentValue: number;
        acCurrentVoltageValue: number;
        acCurrentPowerValue: number;
        // biome-ignore lint/style/useNamingConvention: Keep the Zigbee attribute name unchanged.
        outlet_control_protect: number;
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
        outputEnergyToday: number;
        outputEnergyMonth: number;
        totalOutputEnergyConsumption: number;
    };
    commands: {
        protocolData: {data: number[]};
        clearHistory: {deviceType: number; deviceLength: number; eventType: number};
        readRecord: {data: number[]};
        readElectricityRecords: {data: number[]};
    };
    commandResponses: {
        readRecordResp: {data: number[]};
    };
}

// Firmware-dependent behavior retained from BASIC-ZB1GSP.
const manhotFeatureGates = {
    basiczb1gsp_support_output_energy: firmwareSupportFeaturesVersion("1.3.0", "higher"),
    basiczb1gsp_legacy_read_consumption: firmwareSupportFeaturesVersion("1.3.0", "lower"),
    basiczb1gsp_legacy_on_off_reporting: firmwareSupportFeaturesVersion("1.0.5", "lower"),
} satisfies Record<string, FirmwareFeatureGate>;

const manhotBasicZB1GSPConfigureReadAttributes = [
    "acCurrentCurrentValue",
    "acCurrentVoltageValue",
    "acCurrentPowerValue",
    0x7003,
    "outlet_control_protect",
    "totalEnergyConsumption",
    "energyToday",
    "energyMonth",
    "energyYesterday",
] satisfies (keyof ManhotZBCZB1GSP["attributes"] | number)[];

/** Inching-control implementation copied locally for Manhot ownership. */
const manhotInchingControlSet = (maxTime = 3599.5): ModernExtend => {
    const clusterName = "customClusterEwelink";
    const commandName = "protocolData";
    const inchingExpose = e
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
        .withFeature(e.binary("inching_mode", ea.SET, "ON", "OFF").withDescription("Set inching off or inching on mode.").withValueToggle("ON"));

    const inchingExposes = utils.exposeEndpoints(inchingExpose, undefined);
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

                const tmpTime = Number(Math.round(Number((value[inchingTime as keyof typeof value] * 2).toFixed(1))).toFixed(1));
                const payloadValue: number[] = [];
                payloadValue[0] = 0x01; // Cmd
                payloadValue[1] = 0x17; // SubCmd
                payloadValue[2] = 0x07; // Length
                payloadValue[3] = 0x80; // SeqNum
                payloadValue[4] = 0x00; // Mode
                if (value[inchingControl as keyof typeof value] !== "DISABLE") payloadValue[4] |= 0x80;
                if (value[inchingMode as keyof typeof value] !== "OFF") payloadValue[4] |= 0x01;
                payloadValue[5] = meta.endpoint_name === "l2" ? 0x01 : 0x00; // Channel
                payloadValue[6] = tmpTime & 0xff; // Timeout low byte
                payloadValue[7] = (tmpTime >> 8) & 0xff; // Timeout high byte
                payloadValue[8] = 0x00; // Reserve
                payloadValue[9] = 0x00;
                payloadValue[10] = 0x00; // CheckCode
                for (let i = 0; i < payloadValue[2] + 3; i++) payloadValue[10] ^= payloadValue[i];

                await entity.command<typeof clusterName, typeof commandName, ManhotZBCZB1GSP>(
                    clusterName,
                    commandName,
                    {data: payloadValue},
                    {manufacturerCode: Zcl.ManufacturerCode.SHENZHEN_COOLKIT_TECHNOLOGY_CO_LTD},
                );
                return {state: {[key]: value}};
            },
        },
    ];

    return {exposes: inchingExposes, fromZigbee: [], toZigbee, isModernExtend: true};
};

/** Clear historical electricity data. */
const manhotClearConsumptionHistory = (): ModernExtend => {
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
                await entity.command<typeof clusterName, typeof commandName, ManhotZBCZB1GSP>(clusterName, commandName, clearPayload, {
                    disableDefaultResponse: false,
                });
                return {state: {clear_history: normalizedValue, consumption_records: null, consumption_records_dst: null}};
            },
        },
    ];

    return {
        exposes: [e.enum("clear_history", ea.SET, ["clear"]).withDescription("Clear historical electricity data.")],
        toZigbee,
        isModernExtend: true,
    };
};

/** Legacy consumption-record reader retained for firmware before 1.3.0. */
const manhotReadConsumptionRecord = (): ModernExtend => {
    const clusterName = "customClusterEwelink" as const;
    const commandName = "readRecord" as const;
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

    const fromZigbee: Fz.Converter<typeof clusterName, ManhotZBCZB1GSP, ["raw"]>[] = [
        {
            cluster: clusterName,
            type: ["raw"],
            convert: (model, msg, publish, options, meta) => {
                if (!(msg.data instanceof Buffer)) return;
                const parsedRawCommand = parseSWVZFRawZclCommand(msg.data);
                if (parsedRawCommand?.commandId !== 0x02) return;
                const body = parsedRawCommand.payload;
                if (body.length < 4) return;

                const status = body[0];
                const subCmd = body[1];
                const offset = body[2];
                const recordIndex = body[3];
                const recordData = Array.from(body.subarray(4));
                if (![0, 1, 2].includes(subCmd)) return;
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
                        const usage = (recordData[i + 2] | (recordData[i + 3] << 8) | (recordData[i + 4] << 16) | (recordData[i + 5] << 24)) >>> 0;
                        if (usage !== 0xffffffff) records.push({day_offset: dayOffset, hour, usage});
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
                    if (recordIndex === 1) start.setHours(start.getHours() + 18);
                    for (let i = 0; i + 3 < recordData.length; i += 4) {
                        const usage = (recordData[i] | (recordData[i + 1] << 8) | (recordData[i + 2] << 16) | (recordData[i + 3] << 24)) >>> 0;
                        const end = new Date(start.getTime() + 3600 * 1000);
                        if (usage !== 0xffffffff) records.push({usage, start: start.toISOString(), end: end.toISOString()});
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
                    if (recordIndex === 1) start.setDate(start.getDate() + 18);
                    for (let i = 0; i + 3 < recordData.length; i += 4) {
                        const usage = (recordData[i] | (recordData[i + 1] << 8) | (recordData[i + 2] << 16) | (recordData[i + 3] << 24)) >>> 0;
                        const end = new Date(start.getTime());
                        end.setDate(end.getDate() + 1);
                        if (usage !== 0xffffffff) records.push({usage, start: start.toISOString(), end: end.toISOString()});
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
                            for (const record of existing.records) mergedByRange.set(`${record.start}|${record.end}`, record);
                            for (const record of value.records ?? []) mergedByRange.set(`${record.start}|${record.end}`, record);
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
                    if (offset < 0 || offset > 6)
                        throw new Error(`read_consumption_records offset out of range for get24Hours: ${offset} (expected 0..6)`);
                    if (![0, 1, 240].includes(index))
                        throw new Error(`read_consumption_records index out of range for get24Hours: ${index} (expected 0, 1, 240)`);
                } else if (type === "get30Days") {
                    subCmd = 0x01;
                    if (offset < 0 || offset > 5)
                        throw new Error(`read_consumption_records offset out of range for get30Days: ${offset} (expected 0..5)`);
                    if (![0, 1].includes(index))
                        throw new Error(`read_consumption_records index out of range for get30Days: ${index} (expected 0, 1)`);
                } else {
                    subCmd = 0x02;
                    if (offset !== 0) throw new Error(`read_consumption_records offset for get180Days must be 0, got ${offset}`);
                    if (index !== 0) throw new Error(`read_consumption_records index for get180Days must be 0, got ${index}`);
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
                    await entity.command<typeof clusterName, typeof commandName, ManhotZBCZB1GSP>(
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

    return {exposes: [expose], fromZigbee, toZigbee, isModernExtend: true};
};

/** Multi-packet electricity-history reader used by firmware 1.3.0 and newer. */
const manhotReadRecordWithMultiConsumption = (args: {withCost: boolean}): ModernExtend => {
    const clusterName = "customClusterEwelink" as const;
    const commandName = "readElectricityRecords" as const;
    const recordTypes = {hour: 0x00, day: 0x01, month: 0x02, year: 0x03} as const;
    const recordTypeBySubCommand: {[key: number]: keyof typeof recordTypes} = {0: "hour", 1: "day", 2: "month", 3: "year"};
    const electricityRecordSubCommands = [0, 1, 2, 3];
    const energyRecord24hSubCommand = 0x04;
    const readRecordTimeout = 10 * 1000;
    const readAllRecordTime = 0xffffffff;

    type RecordType = keyof typeof recordTypes;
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
    const getReadRecordCacheKey = (endpoint: Zh.Endpoint, subCommand: number): string => `${endpoint.deviceIeeeAddress}_${endpoint.ID}_${subCommand}`;
    const clearReadRecordCacheTimeout = (cache: ReadRecordCache): void => {
        if (cache.timeout !== undefined) {
            clearTimeout(cache.timeout);
            delete cache.timeout;
        }
    };
    const clearReadRecordCache = (cacheKey: string): void => {
        const cache = readRecordCaches.get(cacheKey);
        if (cache !== undefined) clearReadRecordCacheTimeout(cache);
        readRecordCaches.delete(cacheKey);
    };
    const getReadRecordRecords = (cache: ReadRecordCache): KeyValueAny[] =>
        Array.from(cache.recordsByPacket.keys())
            .sort((a, b) => a - b)
            .flatMap((packetIndex) => cache.recordsByPacket.get(packetIndex) ?? []);

    const getMonthStartUtcSeconds = (utcSeconds: number, monthOffset: number, offsetSeconds: number): number => {
        const localDate = new Date((utcSeconds + offsetSeconds) * 1000);
        const monthStartLocalMs = Date.UTC(localDate.getUTCFullYear(), localDate.getUTCMonth() + monthOffset, 1);
        return Math.floor(monthStartLocalMs / 1000) - offsetSeconds;
    };
    const getRecordsTimeRangeLog = (records: KeyValueAny[]): string => {
        const recordsWithTime = records.filter((record) => utils.isString(record.start) && utils.isString(record.end));
        if (recordsWithTime.length === 0) return "";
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
        if (records.length === 0) return records;
        // Year responses omit last_package_time_stamp, so use the requested end month as the anchor.
        const timeAnchor = subCommand === recordTypes.year ? (lastPackageTime ?? cache.endTime) : lastPackageTime;
        if (timeAnchor === undefined) return records;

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
                if (subCommand === recordTypes.day || subCommand === recordTypes.month) interval = 24 * 3600;
                if (subCommand === recordTypes.day || subCommand === recordTypes.month) {
                    end = timeAnchor - (records.length - 1 - index) * interval;
                    start = end - interval;
                } else {
                    start = timeAnchor - (records.length - 1 - index) * interval;
                    end = start + interval;
                }
            }
            return {...record, start: formatRecordTime(start, cache), end: formatRecordTime(end, cache)};
        });
    };

    // Publish records already received if the next packet does not arrive.
    const startReadRecordCacheWithTimeout = (cacheKey: string, cache: ReadRecordCache, publish: Publish): void => {
        clearReadRecordCacheTimeout(cache);
        cache.timeout = setTimeout(() => {
            if (readRecordCaches.get(cacheKey) !== cache) return;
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
            data.push(cache.electricalFlag, ...toUInt32LEBytes(cache.startTime), ...toUInt32LEBytes(cache.endTime), ...toUInt16LEBytes(packetIndex));
        } else if (cache.subCommand === energyRecord24hSubCommand) {
            data.push(...toUInt16LEBytes(packetIndex));
        } else {
            throw new Error(`Cannot read ${cache.type} packet ${packetIndex}, unsupported sub command ${cache.subCommand}`);
        }
        await entity.command<typeof clusterName, typeof commandName, ManhotZBCZB1GSP>(
            clusterName,
            commandName,
            {data},
            {disableDefaultResponse: true, disableResponse: false},
        );
    };

    // The device encodes local wall-clock time as seconds since 2000-01-01.
    const parseRecordTime = (value: unknown, field: string, offsetSeconds: number): number => {
        if (!utils.isString(value)) throw new Error(`Invalid read_electricity_records.${field}, expected ISO 8601 datetime with timezone`);
        const utcSeconds = parseIsoWithOffsetToUtcSeconds(value);
        if (utcSeconds === undefined || utcSeconds < YEAR_2000_IN_UTC) {
            throw new Error(`Invalid read_electricity_records.${field}, expected ISO 8601 datetime with timezone at or after 2000-01-01T00:00:00Z`);
        }
        return utcToDeviceLocal2000Seconds(utcSeconds, offsetSeconds);
    };
    const getRecordTimeOffsetSeconds = (value: unknown, field: string): number => {
        if (!utils.isString(value)) throw new Error(`Invalid read_electricity_records.${field}, expected ISO 8601 datetime with timezone`);
        if (value.endsWith("Z")) return 0;
        const offsetMatch = value.match(/([+-])(\d{2}):(\d{2})$/);
        if (offsetMatch === null) throw new Error(`Invalid read_electricity_records.${field}, expected ISO 8601 datetime with timezone`);
        const offsetHours = Number(offsetMatch[2]);
        const offsetMinutes = Number(offsetMatch[3]);
        if (offsetHours > 23 || offsetMinutes > 59) {
            throw new Error(`Invalid read_electricity_records.${field}, expected a valid timezone offset`);
        }
        const sign = offsetMatch[1] === "+" ? 1 : -1;
        return sign * (offsetHours * 60 + offsetMinutes) * 60;
    };
    const formatRecordTime = (deviceSeconds: number, cache: ReadRecordCache): string =>
        formatUtcSecondsToIsoWithOffset(deviceLocal2000ToUTCSeconds(deviceSeconds, cache.offsetSeconds), cache.offsetSeconds);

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
            e.text("start_time", ea.SET).withDescription("Record start time in ISO 8601 format with timezone. Example: 2026-05-20T12:00:00+08:00."),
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

    const fromZigbee: Fz.Converter<typeof clusterName, ManhotZBCZB1GSP, ["raw"]>[] = [
        {
            cluster: clusterName,
            type: ["raw"],
            convert: (model, msg, publish) => {
                if (!(msg.data instanceof Buffer)) return;
                const parsedRawCommand = parseSWVZFRawZclCommand(msg.data);
                const isServerToClient = (msg.data[0] & 0b1000) !== 0;
                if (parsedRawCommand?.commandId !== 0x0d || !isServerToClient) return;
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
                            if (packetLastPackageTime !== 0) lastPackageTime = packetLastPackageTime;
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
                        if (readRecordCaches.get(cacheKey) !== cache) return;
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
                const publishedPayload: KeyValueAny = {type, records: publishedRecords};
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
                if (!utils.isEndpoint(entity)) throw new Error(`${key} can only be used on a device endpoint`);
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
                    if (endTime < startTime) throw new Error(`Invalid ${key}.end_time, expected end_time to be greater than or equal to start_time`);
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
                if (!utils.isEndpoint(entity)) throw new Error(`${key} can only be used on a device endpoint`);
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
                    const supportedFields = args.withCost ? "with_energy, with_reverse_energy or with_cost" : "with_energy or with_reverse_energy";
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

    return {exposes, fromZigbee, toZigbee, isModernExtend: true};
};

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
        description: "DIN rail Zigbee smart switch with power monitoring",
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
            m.onOff({powerOnBehavior: true, skipDuplicateTransaction: true, configureReporting: false}),
            manhotInchingControlSet(),
            m.binary<"customClusterEwelink", ManhotZBCZB1GSP>({
                name: "network_indicator",
                cluster: "customClusterEwelink",
                attribute: "networkLed",
                description: "Network indicator settings, turn off/on the blue online status network indicator.",
                entityCategory: "config",
                valueOff: [false, 0],
                valueOn: [true, 1],
            }),
            m.numeric<"customClusterEwelink", ManhotZBCZB1GSP>({
                name: "power",
                cluster: "customClusterEwelink",
                attribute: "acCurrentPowerValue",
                description: "Active power",
                unit: "W",
                access: "STATE_GET",
                reporting: {min: "10_SECONDS", max: "MAX", change: 0},
                fzConvert: (model, msg, publish, options, meta) => {
                    if ("acCurrentPowerValue" in msg.data) return {power: signedInt32MilliToValue(msg.data.acCurrentPowerValue)};
                },
            }),
            m.numeric<"customClusterEwelink", ManhotZBCZB1GSP>({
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
            m.numeric<"customClusterEwelink", ManhotZBCZB1GSP>({
                name: "voltage",
                cluster: "customClusterEwelink",
                attribute: "acCurrentVoltageValue",
                description: "Voltage",
                unit: "V",
                access: "STATE_GET",
                scale: 1000,
            }),
            m.numeric<"customClusterEwelink", ManhotZBCZB1GSP>({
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
                m.numeric<"customClusterEwelink", ManhotZBCZB1GSP>({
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
                manhotFeatureGates.basiczb1gsp_support_output_energy,
            ),
            m.numeric<"customClusterEwelink", ManhotZBCZB1GSP>({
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
                m.numeric<"customClusterEwelink", ManhotZBCZB1GSP>({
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
                manhotFeatureGates.basiczb1gsp_support_output_energy,
            ),
            m.numeric<"customClusterEwelink", ManhotZBCZB1GSP>({
                name: "energy_yesterday",
                homeassistant: {name: "Energy yesterday"},
                cluster: "customClusterEwelink",
                attribute: "energyYesterday",
                description: "Electricity consumption for the yesterday",
                unit: "kWh",
                scale: 1000,
                access: "STATE_GET",
            }),
            m.numeric<"customClusterEwelink", ManhotZBCZB1GSP>({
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
                m.numeric<"customClusterEwelink", ManhotZBCZB1GSP>({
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
                manhotFeatureGates.basiczb1gsp_support_output_energy,
            ),
            m.binary<"customClusterEwelink", ManhotZBCZB1GSP>({
                name: "outlet_control_protect",
                cluster: "customClusterEwelink",
                attribute: "outlet_control_protect",
                description: "Outlet overload protection Settings",
                valueOff: [false, 0],
                valueOn: [true, 1],
                entityCategory: "config",
            }),
            m.binary<"customClusterEwelink", ManhotZBCZB1GSP>({
                name: "ac_current_max_overload_enable",
                cluster: "customClusterEwelink",
                attribute: "acCurrentMaxOverloadEnable",
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                description: "AC current overload protection enable",
                access: "ALL",
                entityCategory: "config",
            }),
            m.numeric<"customClusterEwelink", ManhotZBCZB1GSP>({
                name: "ac_current_max_overload",
                cluster: "customClusterEwelink",
                attribute: "acCurrentMaxOverload",
                description: "AC current overload threshold",
                unit: "A",
                scale: 1000,
                valueMin: 0.1,
                valueMax: 63,
                valueStep: 0.1,
                access: "ALL",
                entityCategory: "config",
            }),
            m.binary<"customClusterEwelink", ManhotZBCZB1GSP>({
                name: "ac_voltage_max_overload_enable",
                cluster: "customClusterEwelink",
                attribute: "acVoltageMaxOverloadEnable",
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                description: "AC voltage overload protection enable",
                access: "ALL",
                entityCategory: "config",
            }),
            m.numeric<"customClusterEwelink", ManhotZBCZB1GSP>({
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
            m.binary<"customClusterEwelink", ManhotZBCZB1GSP>({
                name: "ac_power_max_overload_enable",
                cluster: "customClusterEwelink",
                attribute: "acPowerMaxOverloadEnable",
                valueOn: ["ON", 1],
                valueOff: ["OFF", 0],
                description: "AC power overload protection enable",
                access: "ALL",
                entityCategory: "config",
            }),
            m.numeric<"customClusterEwelink", ManhotZBCZB1GSP>({
                name: "ac_power_max_overload",
                cluster: "customClusterEwelink",
                attribute: "acPowerMaxOverload",
                description: "AC power overload threshold (runtime validated by detected supply band)",
                unit: "W",
                scale: 1000,
                valueMin: 10,
                valueMax: 13860,
                valueStep: 1,
                access: "ALL",
                entityCategory: "config",
            }),
            withConditionalExpose(manhotReadConsumptionRecord(), manhotFeatureGates.basiczb1gsp_legacy_read_consumption),
            withConditionalExpose(manhotReadRecordWithMultiConsumption({withCost: false}), manhotFeatureGates.basiczb1gsp_support_output_energy),
            manhotClearConsumptionHistory(),
        ],
        ota: false,
        configure: async (device, coordinatorEndpoint) => {
            const endpoint = device.getEndpoint(1);
            const configureReadAttributes: (keyof ManhotZBCZB1GSP["attributes"] | number)[] = [...manhotBasicZB1GSPConfigureReadAttributes];
            await reporting.bind(endpoint, coordinatorEndpoint, ["genOnOff", "customClusterEwelink", "seMetering"]);
            // onOff configReport is not supported on firmware >= 1.0.5, device reports proactively.
            if (manhotFeatureGates.basiczb1gsp_legacy_on_off_reporting(device)) {
                await reporting.onOff(endpoint, {min: 0, max: 65000, change: 1});
            }
            if (manhotFeatureGates.basiczb1gsp_support_output_energy(device)) {
                configureReadAttributes.push("outputEnergyToday", "outputEnergyMonth", "totalOutputEnergyConsumption");
            }
            await endpoint.configureReporting<"customClusterEwelink", ManhotZBCZB1GSP>("customClusterEwelink", [
                {attribute: "energyMonth", minimumReportInterval: 60, maximumReportInterval: 3600, reportableChange: 50},
                {attribute: "energyYesterday", minimumReportInterval: 60, maximumReportInterval: 3600, reportableChange: 50},
                {attribute: "energyToday", minimumReportInterval: 60, maximumReportInterval: 3600, reportableChange: 50},
                {attribute: "totalEnergyConsumption", minimumReportInterval: 60, maximumReportInterval: 3600, reportableChange: 50},
            ]);
            await readAttributesInBatches<"customClusterEwelink", ManhotZBCZB1GSP>(
                "customClusterEwelink",
                configureReadAttributes,
                endpoint,
                defaultResponseOptions,
            );
            await endpoint.read("seMetering", ["multiplier", "divisor"]);
            await reporting.currentSummDelivered(endpoint);
        },
    },
];
