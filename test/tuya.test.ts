import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {Zcl} from "zigbee-herdsman";
import {findByDevice, type Tz} from "../src/index";
import * as legacy from "../src/lib/legacy";
import * as globalStore from "../src/lib/store";
import * as tuya from "../src/lib/tuya";
import type {Definition, Fz, KeyValue, KeyValueAny, OnEvent} from "../src/lib/types";
import {mockDevice} from "./utils";

describe("lib/tuya", () => {
    describe("tuyaBase data queries", () => {
        const maxIntervalSeconds = 20 * 24 * 60 * 60;
        const invalidIntervals = [maxIntervalSeconds + 0.001, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NaN];
        beforeEach(() => vi.useFakeTimers());
        afterEach(() => {
            vi.clearAllTimers();
            vi.useRealTimers();
            globalStore.clear();
        });
        const setup = (args: Parameters<typeof tuya.modernExtend.tuyaBase>[0] = {dp: true, queryIntervalSeconds: 0}) => {
            const extension = tuya.modernExtend.tuyaBase(args);
            const device = mockDevice({modelID: "TS0601", endpoints: [{ID: 2}]});
            const command = vi.mocked(device.endpoints[0].command);
            const base = {device, state: {}, deviceExposesChanged: () => {}};
            const emit = async (event: OnEvent.Event) => {
                for (const handler of extension.onEvent) await handler(event);
            };
            return {
                extension,
                device,
                command,
                start: (options: KeyValue = {}) => emit({type: "start", data: {...base, options}}),
                changeOptions: (from: KeyValue, to: KeyValue) => emit({type: "deviceOptionsChanged", data: {...base, options: to, from, to}}),
                announce: () => emit({type: "deviceAnnounce", data: {...base, options: {}}}),
            };
        };

        it("exposes query intervals with a disabled default for DP devices", async () => {
            const {extension, command, start, changeOptions} = setup();
            expect(extension.options.map((option) => option.name)).toEqual(["time_start", "data_query_interval"]);
            const option = tuya.options.dataQueryInterval();
            expect([option.unit, option.value_min, option.value_max]).toEqual(["s", undefined, maxIntervalSeconds]);
            await start();
            await vi.advanceTimersByTimeAsync(120000);
            expect(command).not.toHaveBeenCalled();
            await changeOptions({}, {data_query_interval: 2.5});
            await vi.advanceTimersByTimeAsync(2500);
            expect(command).toHaveBeenCalledExactlyOnceWith("manuSpecificTuya", "dataQuery", {});
        });

        it.each([{}, {dp: true}] as const)("keeps undeclared query polling disabled (%j)", async (args) => {
            const {extension, device, command, start, changeOptions} = setup(args);
            expect(extension.options.map((option) => option.name)).toEqual(["time_start"]);
            expect(extension.fromZigbee.includes(tuya.fz.datapoints)).toBe("dp" in args);
            expect(extension.toZigbee.includes(tuya.tz.datapoints)).toBe("dp" in args);
            const otherTimer = {};
            globalStore.putValue(device.ieeeAddr, "query_interval", otherTimer);
            await start({data_query_interval: 1});
            await changeOptions({data_query_interval: 1}, {data_query_interval: 2});
            await vi.advanceTimersByTimeAsync(120000);
            expect(command).not.toHaveBeenCalled();
            expect(vi.getTimerCount()).toBe(0);
            expect(globalStore.getValue(device.ieeeAddr, "query_interval")).toBe(otherTimer);
        });

        it("preserves explicitly configured fixed queries for non-DP devices without exposing an option", async () => {
            const {extension, command, start} = setup({queryIntervalSeconds: 60});
            expect(extension.options.map((option) => option.name)).toEqual(["time_start"]);
            expect(extension.fromZigbee).not.toContain(tuya.fz.datapoints);
            await start({data_query_interval: 0});
            await vi.advanceTimersByTimeAsync(59999);
            expect(command).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(1);
            expect(command).toHaveBeenCalledExactlyOnceWith("manuSpecificTuya", "dataQuery", {});
        });

        it.each([0.1, maxIntervalSeconds])("accepts a valid interval of %s seconds", async (seconds) => {
            const {command, start} = setup();
            await start({data_query_interval: seconds});
            await vi.advanceTimersByTimeAsync(seconds * 1000 - 1);
            expect(command).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(1);
            expect(command).toHaveBeenCalledExactlyOnceWith("manuSpecificTuya", "dataQuery", {});
        });

        it.each(invalidIntervals)("clears existing queries before rejecting interval %s", async (seconds) => {
            const {command, start, changeOptions} = setup();
            const enabled = {data_query_interval: 1};
            const invalid = {data_query_interval: seconds};
            await start(enabled);
            await expect(changeOptions(enabled, invalid)).rejects.toThrow();
            expect(vi.getTimerCount()).toBe(0);
            await vi.advanceTimersByTimeAsync(5000);
            expect(command).not.toHaveBeenCalled();

            const pending = Promise.withResolvers<Record<string, never>>();
            command.mockReturnValueOnce(pending.promise);
            await start(enabled);
            await vi.advanceTimersByTimeAsync(1000);
            expect(command).toHaveBeenCalledTimes(1);
            await expect(changeOptions(enabled, invalid)).rejects.toThrow();
            pending.resolve({});
            await vi.advanceTimersByTimeAsync(5000);
            expect(command).toHaveBeenCalledTimes(1);
            expect(vi.getTimerCount()).toBe(0);
        });

        it.each([
            {seconds: 60, disabled: 0},
            {seconds: 15, disabled: -1},
        ])("uses a $seconds-second default, accepts changes and disables with $disabled", async ({seconds, disabled}) => {
            const {command, start, changeOptions} = setup({dp: true, queryIntervalSeconds: seconds});
            await start();
            await vi.advanceTimersByTimeAsync(seconds * 1000 - 1);
            expect(command).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(1);
            expect(command).toHaveBeenCalledExactlyOnceWith("manuSpecificTuya", "dataQuery", {});
            await changeOptions({}, {data_query_interval: 2.5});
            await vi.advanceTimersByTimeAsync(2499);
            expect(command).toHaveBeenCalledTimes(1);
            await vi.advanceTimersByTimeAsync(1);
            expect(command).toHaveBeenCalledTimes(2);
            await changeOptions({data_query_interval: 2.5}, {data_query_interval: disabled});
            await vi.advanceTimersByTimeAsync(120000);
            expect(command).toHaveBeenCalledTimes(2);
            await changeOptions({data_query_interval: disabled}, {});
            await vi.advanceTimersByTimeAsync(seconds * 1000 - 1);
            expect(command).toHaveBeenCalledTimes(2);
            await vi.advanceTimersByTimeAsync(1);
            expect(command).toHaveBeenCalledTimes(3);
        });

        it.each([0, -1])("keeps announce/configure support and cannot restart an in-flight query after disabling with %s", async (disabled) => {
            const {extension, command, start, changeOptions, announce} = setup({
                dp: true,
                queryOnConfigure: true,
                queryOnDeviceAnnounce: true,
                queryIntervalSeconds: 3,
            });
            expect(extension.configure).toContain(tuya.configureQuery);
            expect(extension.fromZigbee).toContain(tuya.fz.datapoints);
            expect(extension.toZigbee).toContain(tuya.tz.datapoints);
            await announce();
            expect(command).toHaveBeenCalledExactlyOnceWith("manuSpecificTuya", "dataQuery", {});
            command.mockClear();
            const pending = Promise.withResolvers<Record<string, never>>();
            command.mockReturnValueOnce(pending.promise);
            await start();
            await vi.advanceTimersByTimeAsync(3000);
            expect(command).toHaveBeenCalledTimes(1);
            await changeOptions({}, {data_query_interval: disabled});
            pending.resolve({});
            await vi.advanceTimersByTimeAsync(9000);
            expect(command).toHaveBeenCalledTimes(1);
            expect(vi.getTimerCount()).toBe(0);
        });
    });

    describe("tuyaWeatherForecast", () => {
        it("uses forecast fields 1 through 3 and includes their humidity in the payload", async () => {
            const {toZigbee} = tuya.modernExtend.tuyaWeatherForecast();
            const converter = toZigbee?.[0];
            expect(converter?.key).toStrictEqual([
                "temperature_0",
                "humidity_0",
                "condition_0",
                "temperature_1",
                "humidity_1",
                "condition_1",
                "temperature_2",
                "humidity_2",
                "condition_2",
                "temperature_3",
                "humidity_3",
                "condition_3",
            ]);

            const device = mockDevice({modelID: "TS0601", manufacturerName: "_TZE28C1000000_o409r73p", endpoints: [{ID: 1}]});
            const definition = await findByDevice(device);
            const state = {
                temperature_0: 27,
                humidity_0: 78,
                condition_0: "sunny",
                temperature_1: 31,
                humidity_1: 80,
                condition_1: "rain",
                temperature_2: 29,
                humidity_2: 75,
                condition_2: "yin",
                temperature_3: 28,
                humidity_3: 85,
                condition_3: "thunder_shower",
            };
            const meta: Tz.Meta = {state, device, message: null, mapped: definition, options: null, publish: null, endpoint_name: null};

            await converter?.convertSet?.(device.endpoints[0], "humidity_3", 85, meta);

            expect(device.endpoints[0].command).toHaveBeenCalledWith("manuSpecificTuya", "tuyaWeatherSync", {
                payload: Buffer.from([
                    0x11, 0x00, 0x12, 0x03, 0x13, 0x01, 0x01, 0x00, 27, 0x00, 31, 0x00, 29, 0x00, 28, 0x02, 0x00, 78, 0x00, 80, 0x00, 75, 0x00, 85,
                    0x03, 100, 118, 114, 143, 0x00,
                ]),
            });
        });
    });

    describe("dpTHZBSettings", () => {
        const {toZigbee, fromZigbee} = tuya.modernExtend.dpTHZBSettings();

        // 0000 disable   writeInt32LE(temp_greater_value * 10)  01 on      unknown   writeInt32LE(temp_lower_value * 10)   01 on
        // 8000 enable                                           00 off     01                                              00 off
        // 2 bytes        4 bytes                                1 byte     1 byte    4 byte                                1 byte

        const enable20OnMinus10Off = {
            to: tuya.dpValueFromString(119, "8000" + "c8000000" + "0101" + "9cffffff" + "00"),
            from: {auto_settings: {enabled: true, temp_greater_then: "ON", temp_greater_value: 20, temp_lower_value: -10, temp_lower_then: "OFF"}},
        };

        const disable0Off0Dot2On = {
            to: tuya.dpValueFromString(119, "0000" + "00000000" + "0001" + "02000000" + "01"),
            from: {auto_settings: {enabled: false, temp_greater_then: "OFF", temp_greater_value: 0, temp_lower_value: 0.2, temp_lower_then: "ON"}},
        };

        it.each([enable20OnMinus10Off, disable0Off0Dot2On])("toZigbee", async (data) => {
            const device = mockDevice({modelID: "TS000F", manufacturerName: "_TZ3218_7fiyo3kv", endpoints: [{}]});
            const definition = await findByDevice(device);
            const meta: Tz.Meta = {state: {}, device, message: null, mapped: definition, options: null, publish: null, endpoint_name: null};
            await toZigbee[0].convertSet(device.endpoints[0], "auto_settings", data.from.auto_settings, {
                ...meta,
                message: data.from,
            });
            // Should disable manual mode
            expect(device.endpoints[0].command).toHaveBeenNthCalledWith(
                1,
                "manuSpecificTuya",
                "sendData",
                {seq: 1, dpValues: [{data: Buffer.from([0]), datatype: 4, dp: 101}]},
                {disableDefaultResponse: true},
            );
            expect(device.endpoints[0].command).toHaveBeenNthCalledWith(
                2,
                "manuSpecificTuya",
                "sendData",
                {seq: 1, dpValues: [data.to]},
                {disableDefaultResponse: true},
            );
        });

        it.each([enable20OnMinus10Off, disable0Off0Dot2On])("fromZigbee", async (data) => {
            const device = mockDevice({modelID: "TS000F", manufacturerName: "_TZ3218_7fiyo3kv", endpoints: [{}]});
            const definition = await findByDevice(device);
            // biome-ignore lint/suspicious/noExplicitAny: generic
            const msg = {data: {dpValues: [data.to]}} as Fz.Message<any, any, any>;
            const result = await fromZigbee[0].convert(definition, msg, null, null, null);
            expect(result).toStrictEqual(data.from);
        });
    });

    describe("tuyaBase gateway connection status", () => {
        it("replies to commandMcuGatewayConnectionStatus without waiting for a response", async () => {
            const device = mockDevice({modelID: "TS0601", manufacturerName: "_TZE284_cjbofhxw", endpoints: [{ID: 1}]});
            const definition = await findByDevice(device);
            const converter = definition.fromZigbee.find((item) => {
                const types = Array.isArray(item.type) ? item.type : [item.type];
                return types.includes("commandMcuGatewayConnectionStatus");
            });
            if (!converter) throw new Error("commandMcuGatewayConnectionStatus converter not found");

            const endpoint = device.getEndpoint(1);
            await converter.convert(
                definition,
                {
                    data: {},
                    endpoint,
                    device,
                    meta: {rawData: Buffer.alloc(0)},
                    groupID: 0,
                    type: "commandMcuGatewayConnectionStatus",
                    cluster: "manuSpecificTuya",
                    linkquality: 0,
                } as never,
                () => {},
                {},
                {device, state: {}, deviceExposesChanged: () => {}},
            );

            expect(endpoint.command).toHaveBeenCalledTimes(1);
            expect(endpoint.command).toHaveBeenCalledWith(
                "manuSpecificTuya",
                "mcuGatewayConnectionStatus",
                {payloadSize: 1, payload: 1},
                expect.objectContaining({disableResponse: true, disableDefaultResponse: true}),
            );
        });
    });

    describe("closuresWindowCovering custom cluster (Tuya covers)", () => {
        // Regression: moesCalibrationTime was declared as ENUM8 (a single byte,
        // max 255). The calibration_time converter writes value * 10 and the
        // exposed max is 500 s -> 5000, which does not fit in a byte:
        //   - calibration_time 26 -> 260 throws RangeError (> 255) before sending
        //   - smaller values (e.g. 25 -> 250) are rejected on-air as
        //     INVALID_DATA_TYPE
        // The attribute must be UINT16 for value * 10 (up to 5000) to encode.
        it("declares moesCalibrationTime as UINT16 so value*10 fits", async () => {
            const device = mockDevice({
                modelID: "TS130F",
                manufacturerName: "_TZ3000_1dd0d5yi",
                endpoints: [{ID: 1, inputClusters: ["closuresWindowCovering"]}],
            });
            const definition = await findByDevice(device);
            // Registers the custom cluster on the device (deviceAddCustomCluster).
            await definition.configure?.(device, device.getEndpoint(1), definition);

            const cluster = device.customClusters.closuresWindowCovering;
            expect(cluster.attributes.moesCalibrationTime).toMatchObject({ID: 0xf003, type: Zcl.DataType.UINT16});
        });

        const setupTs130f = async (manufacturerName = "_TZ3000_yruungrl", initialPosition = 100) => {
            const device = mockDevice({
                modelID: "TS130F",
                manufacturerName,
                endpoints: [{ID: 1, inputClusters: ["closuresWindowCovering"]}],
            });
            const definition = await findByDevice(device);
            const endpoint = device.getEndpoint(1);
            const toConverter = definition.toZigbee.find((converter) => converter.key.includes("position"));
            const fromConverter = definition.fromZigbee.find((converter) => converter.cluster === "closuresWindowCovering");
            if (!toConverter?.convertSet || !fromConverter) throw new Error("TS130F cover converters not found");

            const state = {position: initialPosition};
            const sendPosition = async (position: number) => {
                const commandResult = await toConverter.convertSet(endpoint, "position", position, {
                    device,
                    mapped: definition,
                    message: {position},
                    options: {},
                    state,
                    endpoint_name: undefined,
                    publish: () => {},
                });
                Object.assign(state, commandResult?.state);
            };
            const convert = (data: {currentPositionLiftPercentage?: number; tuyaMovingState?: number}) =>
                fromConverter.convert(
                    definition,
                    {
                        data,
                        endpoint,
                        device,
                        meta: {rawData: Buffer.alloc(0)},
                        groupID: 0,
                        type: "attributeReport",
                        cluster: "closuresWindowCovering",
                        linkquality: 0,
                    },
                    () => {},
                    {},
                    {state, device, deviceExposesChanged: () => {}},
                );

            return {convert, endpoint, sendPosition};
        };

        it("corrects a Nous B4Z stale start position after an optimistic position update", async () => {
            const {convert, endpoint, sendPosition} = await setupTs130f();
            await sendPosition(50);

            expect(convert({currentPositionLiftPercentage: 50, tuyaMovingState: 2})).toMatchObject({position: 50});
            expect(convert({currentPositionLiftPercentage: 100, tuyaMovingState: 1})).toMatchObject({position: 50});
            expect(endpoint.write).toHaveBeenCalledWith("closuresWindowCovering", {currentPositionLiftPercentage: 50}, expect.anything());
        });

        it("does not correct a Nous B4Z STOP report before the target was acknowledged", async () => {
            const {convert, endpoint, sendPosition} = await setupTs130f();
            await sendPosition(50);

            expect(convert({currentPositionLiftPercentage: 100, tuyaMovingState: 1})).toMatchObject({position: 100});
            expect(endpoint.write).not.toHaveBeenCalled();
        });

        it("does not replace an acknowledged Nous B4Z target with a stale moving report", async () => {
            const {convert, endpoint, sendPosition} = await setupTs130f();
            await sendPosition(50);

            expect(convert({currentPositionLiftPercentage: 50, tuyaMovingState: 0})).toMatchObject({position: 50});
            expect(convert({currentPositionLiftPercentage: 100, tuyaMovingState: 0})).toMatchObject({position: 100});
            expect(convert({currentPositionLiftPercentage: 100, tuyaMovingState: 1})).toMatchObject({position: 50});
            expect(endpoint.write).toHaveBeenCalledWith("closuresWindowCovering", {currentPositionLiftPercentage: 50}, expect.anything());
        });

        it("repairs the Lonsonho position attribute after STOP and target arrive in separate reports", async () => {
            vi.useFakeTimers();
            const {convert, endpoint, sendPosition} = await setupTs130f("_TZ3210_ol1uhvza");
            await sendPosition(12);
            endpoint.write.mockClear();

            expect(convert({currentPositionLiftPercentage: 12})).toMatchObject({position: 12});
            expect(convert({tuyaMovingState: 2})).toStrictEqual({});
            expect(convert({currentPositionLiftPercentage: 96})).toMatchObject({position: 96});
            expect(convert({tuyaMovingState: 1})).toStrictEqual({});
            expect(convert({currentPositionLiftPercentage: 12})).toMatchObject({position: 12});
            expect(endpoint.write).not.toHaveBeenCalled();

            await vi.advanceTimersByTimeAsync(1000);

            expect(endpoint.write).toHaveBeenCalledWith("closuresWindowCovering", {currentPositionLiftPercentage: 12}, expect.anything());
            vi.useRealTimers();
        });

        it("primes the Lonsonho start position before sending an intermediate target", async () => {
            const {endpoint, sendPosition} = await setupTs130f("_TZ3210_ol1uhvza");

            await sendPosition(12);

            expect(endpoint.write).toHaveBeenCalledWith("closuresWindowCovering", {currentPositionLiftPercentage: 100}, expect.anything());
            expect(endpoint.command).toHaveBeenCalledWith(
                "closuresWindowCovering",
                "goToLiftPercentage",
                {percentageliftvalue: 12},
                expect.anything(),
            );
            expect(endpoint.write.mock.invocationCallOrder[0]).toBeLessThan(endpoint.command.mock.invocationCallOrder[0]);
        });

        it("does not send duplicate intermediate positions to the Lonsonho controller", async () => {
            const {endpoint, sendPosition} = await setupTs130f("_TZ3210_ol1uhvza", 12);

            await sendPosition(12);

            expect(endpoint.command).not.toHaveBeenCalled();
            expect(endpoint.write).not.toHaveBeenCalled();
        });
    });

    describe("tuyaOnOff power-on behaviour selection", () => {
        const resolveExposes = async (manufacturerName: string) => {
            const device = mockDevice({modelID: "TS0003", manufacturerName, endpoints: [{ID: 1}, {ID: 2}, {ID: 3}]});
            const definition = await findByDevice(device);
            const exposes = typeof definition.exposes === "function" ? definition.exposes(device, {}) : definition.exposes;
            return {definition, properties: exposes.map((expose) => expose.property)};
        };

        it("exposes power_on_behavior for manufacturers using the manuSpecificTuya3 attribute", async () => {
            // `TS0003_switch_3_gang_with_backlight` passes `powerOutageMemory` and `powerOnBehavior2` as
            // complementary predicates. Both are functions, so branching on the option itself always chose
            // `powerOutageMemory`, whose expose is then gated off for these manufacturers, leaving them with
            // no power-on control at all.
            const {properties} = await resolveExposes("_TZ3000_uilitwsy");

            expect(properties).toContain("power_on_behavior_l1");
            expect(properties).toContain("power_on_behavior_l2");
            expect(properties).toContain("power_on_behavior_l3");
            expect(properties).not.toContain("power_outage_memory");
        });

        it("still exposes power_outage_memory for the legacy manufacturers on the same definition", async () => {
            const {properties} = await resolveExposes("_TZ3000_nwidmc4n");

            expect(properties).toContain("power_outage_memory");
            expect(properties).not.toContain("power_on_behavior_l1");
        });

        it("lets power_on_behavior_2 win the shared power_on_behavior key", async () => {
            // Both converters answer to `power_on_behavior`; the first match wins, so the manuSpecificTuya3
            // one has to be registered first or these devices would write moesStartUpOnOff instead.
            const {definition} = await resolveExposes("_TZ3000_uilitwsy");
            const keys = definition.toZigbee.map((converter) => converter.key);
            const powerOnBehavior2 = keys.findIndex((key) => key?.includes("power_on_behavior") && !key.includes("power_outage_memory"));
            const powerOnBehavior1 = keys.findIndex((key) => key?.includes("power_outage_memory"));

            expect(powerOnBehavior2).toBeGreaterThanOrEqual(0);
            expect(powerOnBehavior1).toBeGreaterThanOrEqual(0);
            expect(powerOnBehavior2).toBeLessThan(powerOnBehavior1);
        });
    });

    describe("phaseVariant2WithPhase", () => {
        // Regression: the payload is 8 bytes -- voltage (2), current (3), power (3) --
        // the same layout already decoded by phaseVariant3/phaseVariant4. Only the low
        // 2 bytes of current and power were read, so:
        //   - current wrapped above 65.536 A (68.783 A was reported as 3.247 A)
        //   - the negative power branch used 0x999a, which is the low 16 bits of the
        //     real 24-bit offset 0x99999a, so it corrupted any legitimate reading above
        //     32767 W

        // voltage in 0.1 V, current in mA, power in W
        const payload = (voltage: number, current: number, power: number) =>
            Buffer.from([
                (voltage >> 8) & 0xff,
                voltage & 0xff,
                (current >> 16) & 0xff,
                (current >> 8) & 0xff,
                current & 0xff,
                (power >> 16) & 0xff,
                (power >> 8) & 0xff,
                power & 0xff,
            ]).toString("base64");

        const decode = (phase: string, voltage: number, current: number, power: number) =>
            tuya.valueConverter.phaseVariant2WithPhase(phase).from(payload(voltage, current, power));

        it("suffixes every key with the phase", () => {
            expect(decode("b", 1234, 4252, 519)).toStrictEqual({voltage_b: 123.4, current_b: 4.252, power_b: 519});
        });

        it("decodes readings below the 16 bit boundary", () => {
            expect(decode("l1", 1234, 4252, 519)).toStrictEqual({voltage_l1: 123.4, current_l1: 4.252, power_l1: 519});
            expect(decode("l1", 1200, 65535, 1000)).toStrictEqual({voltage_l1: 120, current_l1: 65.535, power_l1: 1000});
        });

        it.each([
            // captured on TS0601 / _TZE284_x8diwkqb, 68.783 A was reported as 3.247 A
            // https://github.com/Koenkk/zigbee-herdsman-converters/issues/12927
            {voltage: 1196, current: 68783, power: 8216, expected: {voltage_l1: 119.6, current_l1: 68.783, power_l1: 8216}},
            // captured on TS0601 / _TZE284_x8diwkqb with a 5.5 kW and a 7.5 kW heater running
            // https://github.com/Koenkk/zigbee-herdsman-converters/issues/12927
            {voltage: 1190, current: 69610, power: 8270, expected: {voltage_l1: 119, current_l1: 69.61, power_l1: 8270}},
            {voltage: 1195, current: 65951, power: 7867, expected: {voltage_l1: 119.5, current_l1: 65.951, power_l1: 7867}},
            // just past the wrap point, previously reported as 0.0 A / 0.001 A
            {voltage: 1200, current: 65536, power: 1000, expected: {voltage_l1: 120, current_l1: 65.536, power_l1: 1000}},
            {voltage: 1200, current: 65537, power: 1000, expected: {voltage_l1: 120, current_l1: 65.537, power_l1: 1000}},
        ])("does not wrap currents above 65.536 A ($current mA)", ({voltage, current, power, expected}) => {
            expect(decode("l1", voltage, current, power)).toStrictEqual(expected);
        });

        it("keeps current consistent with power and voltage under high load", () => {
            // https://github.com/Koenkk/zigbee-herdsman-converters/issues/12927
            const {voltage_l1, current_l1, power_l1} = decode("l1", 1190, 69610, 8270) as Record<string, number>;
            expect(power_l1).toBeCloseTo(voltage_l1 * current_l1, -2);
        });

        it.each([
            // _TZE200_nslr42tt, two clamps on the same ~19 W load, one of them reversed
            // https://github.com/Koenkk/zigbee2mqtt/issues/18603#issuecomment-2267514694
            // Same capture used to identify the 0x99999a offset (0x19999a gave 8388588 W):
            // https://github.com/Koenkk/zigbee2mqtt/issues/32995#issuecomment-5516351597
            {dp: 6, phase: "a", data: [9, 37, 0, 0, 143, 0, 0, 19], expected: {voltage_a: 234.1, current_a: 0.143, power_a: 19}},
            {dp: 8, phase: "c", data: [9, 38, 0, 0, 146, 153, 153, 134], expected: {voltage_c: 234.2, current_c: 0.146, power_c: -20}},
            // _TZE200_nslr42tt with firmware that encodes negative power as plain 24-bit two's
            // complement (0xfffff7 = -9 W); reversed clamp on an idle circuit. Was reported as
            // 26205 W by the 16 bit decoder and as 6710877 W with the 0x99999a offset.
            {dp: 6, phase: "a", data: [9, 38, 0, 0, 29, 255, 255, 247], expected: {voltage_a: 234.2, current_a: 0.029, power_a: -9}},
            {dp: 6, phase: "a", data: [9, 36, 0, 0, 23, 255, 255, 248], expected: {voltage_a: 234, current_a: 0.023, power_a: -8}},
            // same device, idle phases
            {dp: 7, phase: "b", data: [9, 47, 0, 0, 0, 0, 0, 0], expected: {voltage_b: 235.1, current_b: 0, power_b: 0}},
        ])("decodes captured payload of dp $dp ($data)", ({phase, data, expected}) => {
            const raw = Buffer.from(data).toString("base64");
            expect(tuya.valueConverter.phaseVariant2WithPhase(phase).from(raw)).toStrictEqual(expected);
        });

        it.each([
            // values shown by the old 16 bit decoder (39125, 39124, 39123 W), full 24 bit field reconstructed
            // https://github.com/Koenkk/zigbee2mqtt/issues/18603#issuecomment-2277697295
            {raw: 0x9998d5, expected: -197},
            {raw: 0x9998d4, expected: -198},
            {raw: 0x9998d3, expected: -199},
            // 39317 W shown by the old 16 bit decoder for a reversed clamp on a 5 W load
            // https://github.com/Koenkk/zigbee2mqtt/issues/18603#issuecomment-2276888584
            {raw: 0x999995, expected: -5},
            // regression: was reported as 8388588 W with the 0x19999a offset
            // https://github.com/Koenkk/zigbee2mqtt/issues/32995
            // https://github.com/Koenkk/zigbee2mqtt/issues/32995#issuecomment-5516351597
            {raw: 0x999986, expected: -20},
            {raw: 0x99999a, expected: 0},
            {raw: 0x800000, expected: -1677722},
        ])("reports negative power ($raw -> $expected W)", ({raw, expected}) => {
            expect(decode("l1", 1200, 0, raw)).toStrictEqual({voltage_l1: 120, current_l1: 0, power_l1: expected});
        });

        it("never reports a negative reading as a multi megawatt positive one", () => {
            for (let absolute = 1; absolute <= 50000; absolute++) {
                const {power_l1} = decode("l1", 1200, 0, 0x99999a - absolute) as Record<string, number>;
                expect(power_l1).toBe(-absolute);
            }
        });

        it("decodes negative power sent as plain 24-bit two's complement", () => {
            // Some _TZE200_nslr42tt units do not use the 0x99999a offset. Their negative
            // range (0x99999b..0xffffff) does not overlap the offset encoding, whose
            // negative range ends at 0x99999a.
            for (let absolute = 1; absolute <= 50000; absolute++) {
                const {power_l1} = decode("l1", 1200, 0, 0x1000000 - absolute) as Record<string, number>;
                expect(power_l1).toBe(-absolute);
            }
        });

        it("keeps the two negative encodings apart at the boundary", () => {
            expect(decode("l1", 1200, 0, 0x99999a)).toStrictEqual({voltage_l1: 120, current_l1: 0, power_l1: 0});
            expect(decode("l1", 1200, 0, 0x99999b)).toStrictEqual({voltage_l1: 120, current_l1: 0, power_l1: 0x99999b - 0x1000000});
        });

        it("keeps large positive readings positive", () => {
            expect(decode("l1", 1200, 0, 0x7fffff)).toStrictEqual({voltage_l1: 120, current_l1: 0, power_l1: 0x7fffff});
        });

        it("does not turn a large positive power into a negative one", () => {
            // 40000 W was decoded as 678 W before: 40000 > 0x7fff took the negative
            // branch, giving (0x999a - 40000) * -1
            expect(decode("l1", 1200, 300000, 40000)).toStrictEqual({voltage_l1: 120, current_l1: 300, power_l1: 40000});
        });
    });

    describe("thresholdBlocks", () => {
        // Payloads captured from an EARU EAYCBM-Z-1P (_TZE204_davzgqq0), DP 18
        const converter = tuya.valueConverterBasic.thresholdBlocks([
            [1, "over_current"],
            [3, "over_voltage"],
            [4, "under_voltage"],
        ]);
        const state = {
            over_current_breaker: "ON",
            over_current_threshold: 35,
            over_voltage_breaker: "ON",
            over_voltage_threshold: 265,
            under_voltage_breaker: "ON",
            under_voltage_threshold: 180,
        };
        const meta = (message: KeyValueAny) => ({state, message}) as unknown as Tz.Meta;

        it("decodes every block", () => {
            expect(converter.from(Buffer.from([1, 1, 0, 35, 3, 1, 1, 9, 4, 0, 0, 180]).toString("base64"))).toStrictEqual({
                over_current_breaker: "ON",
                over_current_threshold: 35,
                over_voltage_breaker: "ON",
                over_voltage_threshold: 265,
                under_voltage_breaker: "OFF",
                under_voltage_threshold: 180,
            });
        });

        it("decodes only the blocks present and ignores unknown alarm codes", () => {
            expect(converter.from(Buffer.from([4, 1, 0, 30]).toString("base64"))).toStrictEqual({
                under_voltage_breaker: "ON",
                under_voltage_threshold: 30,
            });
            expect(converter.from(Buffer.from([9, 1, 0, 30]).toString("base64"))).toStrictEqual({});
        });

        it("always writes the full buffer, merging state and message", () => {
            expect(converter.to(266, meta({over_voltage_threshold: 266}))).toStrictEqual([1, 1, 0, 35, 3, 1, 1, 10, 4, 1, 0, 180]);
            expect(converter.to("OFF", meta({over_current_breaker: "OFF", over_current_threshold: 40}))).toStrictEqual([
                1, 0, 0, 40, 3, 1, 1, 9, 4, 1, 0, 180,
            ]);
        });

        it("throws when a block is missing from state", () => {
            expect(() => converter.to(35, {state: {}, message: {over_current_threshold: 35}} as unknown as Tz.Meta)).toThrow();
        });
    });

    describe("TS130F manufacturer-dependent switch type", () => {
        const resolve = async (manufacturerName: string) => {
            const device = mockDevice({modelID: "TS130F", manufacturerName, endpoints: [{ID: 1}]});
            const definition = await findByDevice(device);
            const exposes = typeof definition.exposes === "function" ? definition.exposes(device, {}) : definition.exposes;
            return {definition, exposes, names: exposes.map((expose) => expose.name ?? expose.property ?? expose.type)};
        };

        it("uses the manuSpecificTuya3 wall-switch selector for the Moes ZM-108-M", async () => {
            const {definition, exposes, names} = await resolve("_TZ3210_mldzab8w");

            expect(definition).toMatchObject({model: "ZM-108-M", vendor: "Moes", description: "Smart curtain switch module"});
            expect(names).toStrictEqual([
                "cover",
                "moving",
                "motor_reversal",
                "calibration",
                "calibration_time",
                "indicator_mode",
                "backlight_mode",
                "switch_type_curtain",
            ]);
            expect(exposes.find((expose) => expose.name === "switch_type_curtain")).toMatchObject({
                values: ["flip-switch", "sync-switch", "button-switch", "button2-switch"],
            });
        });

        it("leaves the generic TS130F switch type unchanged", async () => {
            const {definition, names} = await resolve("_TZ3000_unlistedxx");

            expect(definition).toMatchObject({model: "TS130F", vendor: "Tuya", description: "Curtain/blind switch"});
            expect(names).toStrictEqual([
                "cover",
                "moving",
                "motor_reversal",
                "calibration",
                "calibration_time",
                "indicator_mode",
                "backlight_mode",
                "switch_type",
            ]);
        });
    });

    describe("TS0001 manufacturer-dependent settings", () => {
        // Endpoint layout as reported by a _TZ3000_p26flek3: ep1 carries genOnOff plus the Tuya
        // private clusters 0xE000 and 0xE001 (switch type, power-on behaviour); ep242 is green power.
        // The device lists 0xE000 but has no configurable inching: it always pulses for a fixed ~1 s,
        // whatever inching state or time is written.
        const layout = [
            {ID: 1, profileID: 260, deviceID: 256, inputClusterIDs: [3, 4, 5, 6, 0xe000, 0xe001, 0], outputClusterIDs: [25, 10]},
            {ID: 242, profileID: 0xa1e0, deviceID: 97, inputClusterIDs: [], outputClusterIDs: [33]},
        ];

        const resolve = async (manufacturerName: string) => {
            const device = mockDevice({modelID: "TS0001", manufacturerName, endpoints: layout});
            const definition = await findByDevice(device);
            const exposes = typeof definition.exposes === "function" ? definition.exposes(device, {}) : definition.exposes;
            // `e.switch()` is a composite without a property of its own, its feature carries `state`.
            const properties = exposes.flatMap((expose) =>
                expose.property
                    ? [expose.property]
                    : "features" in expose && expose.features
                      ? expose.features.map((feature) => feature.property)
                      : [],
            );
            return {definition, properties};
        };

        it("exposes the settings _TZ3000_p26flek3 reports on its private clusters", async () => {
            const {definition, properties} = await resolve("_TZ3000_p26flek3");

            expect(definition.model).toBe("TS0001");
            expect(properties).toStrictEqual(["state", "power_on_behavior", "switch_type", "backlight_mode", "indicator_mode"]);
        });

        it("leaves the settings of _TZ3000_bzzgvet0 unchanged", async () => {
            const {definition, properties} = await resolve("_TZ3000_bzzgvet0");

            // Matched by the generic TS0001 definition, relabelled through its Moes white label.
            expect(definition.model).toBe("ZS-US1-LN");
            expect(properties).toStrictEqual(["state", "power_on_behavior", "switch_type", "backlight_mode"]);
        });

        it("keeps other TS0001 manufacturers on on/off only", async () => {
            const {definition, properties} = await resolve("_TZ3000_unlistedxx");

            expect(definition.model).toBe("TS0001");
            expect(properties).toStrictEqual(["state"]);
        });

        it("writes backlight_mode to tuyaBacklightSwitch and indicator_mode to tuyaBacklightMode", async () => {
            // Both converters handle `backlight_mode` and the first match wins, so the order decides
            // which attribute a backlight_mode write reaches.
            const {definition} = await resolve("_TZ3000_bzzgvet0");

            expect(definition.toZigbee.find((converter) => converter.key?.includes("backlight_mode"))).toBe(tuya.tz.backlight_indicator_mode_2);
            expect(definition.toZigbee.find((converter) => converter.key?.includes("indicator_mode"))).toBe(tuya.tz.backlight_indicator_mode_1);
        });
    });

    describe("TS0601_TZE284_gnpflcoq", () => {
        let sequence = 0;
        const setup = async () => {
            const device = mockDevice({
                modelID: "TS0601",
                manufacturerName: "_TZE284_gnpflcoq",
                ieeeAddr: "0x0000000000000009",
                endpoints: [{ID: 1}],
            });
            const definition = await findByDevice(device);
            return {device, definition, endpoint: device.getEndpoint(1)};
        };

        it("exposes sensitivity levels and the supported vacancy delay range", async () => {
            const {device, definition} = await setup();
            expect(definition.model).toBe("TS0601_TZE284_gnpflcoq");
            const exposes = typeof definition.exposes === "function" ? definition.exposes(device, {}) : definition.exposes;
            expect(exposes).toEqual(
                expect.arrayContaining([
                    expect.objectContaining({property: "sensitivity", type: "enum", values: ["low", "middle", "high"]}),
                    expect.objectContaining({property: "fading_time", type: "numeric", value_min: 10, value_max: 180, unit: "s"}),
                ]),
            );
        });

        it.each([
            {key: "sensitivity", value: "low", dp: 9, datatype: 4, data: [0]},
            {key: "sensitivity", value: "middle", dp: 9, datatype: 4, data: [1]},
            {key: "sensitivity", value: "high", dp: 9, datatype: 4, data: [2]},
            {key: "fading_time", value: 10, dp: 12, datatype: 2, data: [0, 0, 0, 10]},
            {key: "fading_time", value: 180, dp: 12, datatype: 2, data: [0, 0, 0, 180]},
        ])("writes and reads $key=$value using DP $dp", async ({key, value, dp, datatype, data}) => {
            const {device, definition, endpoint} = await setup();
            const meta: Tz.Meta = {
                state: {},
                device,
                deviceExposesChanged: () => {},
                message: {[key]: value},
                mapped: definition,
                options: {},
                publish: null,
                endpoint_name: null,
            };
            expect(definition.toZigbee).toContain(tuya.tz.datapoints);
            await tuya.tz.datapoints.convertSet(endpoint, key, value, meta);
            expect(endpoint.command).toHaveBeenCalledExactlyOnceWith(
                "manuSpecificTuya",
                "dataRequest",
                expect.objectContaining({dpValues: [{dp, datatype, data: Buffer.from(data)}]}),
                expect.anything(),
            );
            const msg = {
                data: {dpValues: [{dp, datatype, data: Buffer.from(data)}]},
                device,
                endpoint,
                meta: {zclTransactionSequenceNumber: ++sequence},
            } as unknown as Fz.Message;
            expect(definition.fromZigbee).toContain(tuya.fz.datapoints);
            const result = await tuya.fz.datapoints.convert(definition, msg, null, {}, {state: {}, device, deviceExposesChanged: () => {}});
            expect(result).toEqual({[key]: value});
        });

        it("does not interpret temperature compensation as vacancy delay", async () => {
            const {device, definition, endpoint} = await setup();
            const msg = {
                data: {dpValues: [{dp: 102, datatype: 2, data: Buffer.from([0, 0, 0, 30])}]},
                device,
                endpoint,
                meta: {zclTransactionSequenceNumber: ++sequence},
            } as unknown as Fz.Message;
            const result = await tuya.fz.datapoints.convert(definition, msg, null, {}, {state: {}, device, deviceExposesChanged: () => {}});
            expect(result).toEqual({});
        });
    });

    describe("MTG075-ZB-RL distance_report (DP 116)", () => {
        const resolve = async (manufacturerName: string) => {
            const device = mockDevice({modelID: "TS0601", manufacturerName, endpoints: [{ID: 1}]});
            const definition = await findByDevice(device);
            const exposes = typeof definition.exposes === "function" ? definition.exposes(device, {}) : definition.exposes;
            return {device, definition, properties: exposes.map((expose) => expose.property)};
        };

        it("exposes distance_report only for the MTG275-ZB-RL (_TZE204_dtzziy1e) and MTG235-ZB-RL (_TZE204_clrdrnya)", async () => {
            const mtg275 = await resolve("_TZE204_dtzziy1e");
            expect(mtg275.definition.model).toStrictEqual("MTG275-ZB-RL");
            expect(mtg275.properties).toContain("distance_report");

            const mtg235 = await resolve("_TZE204_clrdrnya");
            expect(mtg235.definition.model).toStrictEqual("MTG235-ZB-RL");
            expect(mtg235.properties).toContain("distance_report");

            // Same definition, DP 116 not verified on this one.
            const other = await resolve("_TZE204_sbyx0lm6");
            expect(other.definition.model).toStrictEqual("MTG075-ZB-RL");
            expect(other.properties).toContain("target_distance");
            expect(other.properties).not.toContain("distance_report");
        });

        it("writes distance_report to DP 116 as enum", async () => {
            const {device, definition} = await resolve("_TZE204_dtzziy1e");
            const endpoint = device.getEndpoint(1);
            expect(definition.toZigbee).toContain(tuya.tz.datapoints);
            const meta: Tz.Meta = {
                state: {},
                device,
                deviceExposesChanged: () => {},
                message: {distance_report: "OFF"},
                mapped: definition,
                options: {},
                publish: null,
                endpoint_name: null,
            };
            await tuya.tz.datapoints.convertSet(endpoint, "distance_report", "OFF", meta);
            expect(endpoint.command).toHaveBeenCalledWith(
                "manuSpecificTuya",
                "dataRequest",
                expect.objectContaining({dpValues: [{dp: 116, datatype: 4, data: Buffer.from([0])}]}),
                expect.anything(),
            );
        });

        it("reads distance_report from DP 116", async () => {
            const {device, definition} = await resolve("_TZE204_dtzziy1e");
            expect(definition.fromZigbee).toContain(tuya.fz.datapoints);
            const msg = {
                data: {dpValues: [{dp: 116, datatype: 4, data: Buffer.from([1])}]},
                device,
                endpoint: device.getEndpoint(1),
                meta: {zclTransactionSequenceNumber: 1},
                // biome-ignore lint/suspicious/noExplicitAny: generic
            } as Fz.Message<any, any, any>;
            const result = await tuya.fz.datapoints.convert(definition, msg, null, {}, {state: {}, device, deviceExposesChanged: () => {}});
            expect(result).toStrictEqual({distance_report: "ON"});
        });
    });

    describe("SDM01 datapoint variants", () => {
        const newDevice = () => mockDevice({modelID: "TS0601", manufacturerName: "_TZE204_ugekduaj", endpoints: [{ID: 1}]});
        const report = async (device: ReturnType<typeof mockDevice>, seq: number, dps: [number, number][]) => {
            const dpValues = dps.map(([dp, value]) => ({dp, datatype: 2, data: Buffer.from([0, 0, value >> 8, value & 0xff])}));
            const msg = {
                data: {seq, dpValues},
                device,
                endpoint: device.getEndpoint(1),
                meta: {zclTransactionSequenceNumber: seq},
            } as unknown as Fz.Message;
            const meta = {state: {}, device, deviceExposesChanged: () => {}};
            return await (tuya.fz.datapoints as Fz.Converter).convert(await findByDevice(device), msg, null, {}, meta);
        };

        it("uses the original datapoints by default", async () => {
            const device = newDevice();
            expect(
                await report(device, 20001, [
                    [102, 2298],
                    [103, 1234],
                ]),
            ).toStrictEqual({voltage_a: 229.8, current_a: 1.234});
            expect(device.meta.sdm01V2).toBeUndefined();
        });

        it("switches to the v2 datapoints once a v2-only datapoint is reported and remembers it", async () => {
            const device = newDevice();
            expect(
                await report(device, 20002, [
                    [29, 772],
                    [103, 2315],
                ]),
            ).toStrictEqual({power: 772, voltage_a: 231.5});
            expect(await report(device, 20003, [[112, 2301]])).toStrictEqual({voltage_b: 230.1});
            expect(device.meta.sdm01V2).toBe(true);
        });
    });

    describe("TS004F knob configure (ZG-101ZD)", () => {
        // https://github.com/Koenkk/zigbee2mqtt/issues/31917
        const unsupported = () => new Error("ZCL command genBasic.read(...) failed (Status 'UNSUPPORTED_ATTRIBUTE')");

        it("ignores UNSUPPORTED_ATTRIBUTE on the magic packet and tuyaOperationMode write", async () => {
            const device = mockDevice({modelID: "TS004F", manufacturerName: "_TZ3000_gwkzibhs", endpoints: [{ID: 1}]}, "EndDevice");
            const definition = await findByDevice(device);
            expect(definition.model).toStrictEqual("ZG-101ZD");
            const endpoint = device.getEndpoint(1);
            vi.mocked(endpoint.read).mockImplementation((cluster) => (cluster === "genBasic" ? Promise.reject(unsupported()) : Promise.resolve({})));
            vi.mocked(endpoint.write).mockRejectedValue(unsupported());

            await expect(definition.configure?.(device, device.getEndpoint(1), definition)).resolves.toBeUndefined();
            expect(endpoint.read).toHaveBeenCalledWith("genPowerCfg", ["batteryVoltage", "batteryPercentageRemaining"]);
            expect(endpoint.bind).toHaveBeenCalledWith("genOnOff", expect.anything());
        });

        it("ignores UNSUPPORTED_ATTRIBUTE on the tuyaOperationMode read", async () => {
            const device = mockDevice({modelID: "TS004F", manufacturerName: "_TZ3000_gwkzibhs", endpoints: [{ID: 1}]}, "EndDevice");
            const definition = await findByDevice(device);
            expect(definition.model).toStrictEqual("ZG-101ZD");
            const endpoint = device.getEndpoint(1);
            vi.mocked(endpoint.read).mockImplementation((cluster) => (cluster === "genOnOff" ? Promise.reject(unsupported()) : Promise.resolve({})));

            await expect(definition.configure?.(device, device.getEndpoint(1), definition)).resolves.toBeUndefined();
            expect(endpoint.read).toHaveBeenCalledWith("genPowerCfg", ["batteryVoltage", "batteryPercentageRemaining"]);
            expect(endpoint.bind).toHaveBeenCalledWith("genOnOff", expect.anything());
        });

        it("still fails on other errors", async () => {
            const device = mockDevice({modelID: "TS004F", manufacturerName: "_TZ3000_gwkzibhs", endpoints: [{ID: 1}]}, "EndDevice");
            const definition = await findByDevice(device);
            vi.mocked(device.getEndpoint(1).read).mockRejectedValue(new Error("Timeout"));

            await expect(definition.configure?.(device, device.getEndpoint(1), definition)).rejects.toThrow("Timeout");
        });
    });

    describe("TS004F button configure (ZG-101ZL)", () => {
        // https://github.com/Koenkk/zigbee2mqtt/issues/31917
        it("ignores UNSUPPORTED_ATTRIBUTE on the tuyaOperationMode write", async () => {
            const device = mockDevice({modelID: "ZG-101ZL", manufacturerName: "HOBEIAN", endpoints: [{ID: 1}]}, "EndDevice");
            const definition = await findByDevice(device);
            expect(definition.model).toStrictEqual("ERS-10TZBVB-AA");
            const endpoint = device.getEndpoint(1);
            vi.mocked(endpoint.write).mockRejectedValue(new Error("ZCL command genOnOff.write(...) failed (Status 'UNSUPPORTED_ATTRIBUTE')"));

            await expect(definition.configure?.(device, device.getEndpoint(1), definition)).resolves.toBeUndefined();
            expect(endpoint.bind).toHaveBeenCalledWith("genOnOff", expect.anything());
        });

        it("still fails on other errors", async () => {
            const device = mockDevice({modelID: "ZG-101ZL", manufacturerName: "HOBEIAN", endpoints: [{ID: 1}]}, "EndDevice");
            const definition = await findByDevice(device);
            vi.mocked(device.getEndpoint(1).write).mockRejectedValue(new Error("Timeout"));

            await expect(definition.configure?.(device, device.getEndpoint(1), definition)).rejects.toThrow("Timeout");
        });
    });

    describe("number data point encoding", () => {
        it("rounds values to whole numbers before encoding", () => {
            // 1.12 * 100 = 112.00000000000001
            expect(tuya.dpValueFromNumberValue(21, 1.12 * 100)).toStrictEqual({dp: 21, datatype: 2, data: Buffer.from([0, 0, 0, 112])});
            expect(tuya.dpValueFromNumberValue(21, -1.12 * 100)).toStrictEqual({dp: 21, datatype: 2, data: Buffer.from([255, 255, 255, 144])});
        });

        it("writes ME201WZ liquid_depth_max 1.12 as 112", async () => {
            // https://github.com/Koenkk/zigbee2mqtt/issues/33224
            const device = mockDevice({modelID: "TS0601", manufacturerName: "_TZE284_kyyu8rbj", endpoints: [{ID: 1}]});
            const definition = await findByDevice(device);
            expect(definition.model).toStrictEqual("ME201WZ");
            const endpoint = device.getEndpoint(1);
            const meta: Tz.Meta = {
                state: {},
                device,
                deviceExposesChanged: () => {},
                message: {liquid_depth_max: 1.12},
                mapped: definition,
                options: {},
                publish: null,
                endpoint_name: null,
            };
            await tuya.tz.datapoints.convertSet(endpoint, "liquid_depth_max", 1.12, meta);
            expect(endpoint.command).toHaveBeenCalledWith(
                "manuSpecificTuya",
                "dataRequest",
                expect.objectContaining({dpValues: [{dp: 21, datatype: 2, data: Buffer.from([0, 0, 0, 112])}]}),
                expect.anything(),
            );
        });
    });
});

describe("legacy.fz.moes_thermostat", () => {
    const convert = (dpValue: KeyValueAny) =>
        legacy.fz.moes_thermostat.convert(
            {model: "BHT-002"} as Definition,
            {type: "commandDataResponse", data: {dpValues: [dpValue]}} as unknown as Fz.Message,
            () => {},
            {},
            {device: {manufacturerName: "_TZE200_aoclfnxz", ieeeAddr: "0x84ba20fffee2b3da"}} as unknown as Fz.Meta,
        );

    it("converts a heating setpoint report", () => {
        expect(convert({dp: 16, datatype: 2, data: Buffer.from([0, 0, 0, 18])})).toStrictEqual({current_heating_setpoint: 18});
    });

    it("ignores a data point with an unknown datatype instead of publishing undefined", () => {
        // Captured from a BHT-002: an undefined setpoint is dropped by JSON serialisation and erases the cached state
        expect(convert({dp: 16, datatype: 85, data: Buffer.from([17, 217, 6, 0])})).toBeUndefined();
    });
});

describe("Tuya ME201WZ", () => {
    const setup = async (manufacturerName = "_TZE284_kyyu8rbj") => {
        const device = mockDevice({modelID: "TS0601", manufacturerName, endpoints: [{ID: 1}]});
        const definition = await findByDevice(device);
        const convert = (dpValues: unknown[], state: Record<string, unknown>, options: Record<string, unknown> = {filter_level_jumps: true}) =>
            Object.assign(
                {},
                ...definition.fromZigbee
                    .filter((c) => c.cluster === "manuSpecificTuya")
                    .map(
                        (c) =>
                            (c as Fz.Converter).convert(
                                definition,
                                {data: {dpValues}, endpoint: device.getEndpoint(1), device, type: "commandDataReport", meta: {}} as never,
                                vi.fn(),
                                options,
                                {device, state, deviceExposesChanged: () => {}} as never,
                            ) ?? {},
                    ),
            ) as Record<string, unknown>;
        return {convert};
    };
    const state = {liquid_depth: 1.46, liquid_level_percent: 73, liquid_state: "normal", installation_height: 2.17, liquid_depth_max: 2};
    // Depth (cm), percent and liquid state as the sensor sends them together
    const reading = (depth: number, percent: number, liquidState: number) => [
        tuya.dpValueFromNumberValue(2, depth),
        tuya.dpValueFromNumberValue(22, percent),
        tuya.dpValueFromEnum(1, liquidState),
    ];

    it("ignores false echoes", async () => {
        const {convert} = await setup();
        // Captured: -1.1 m, 5 m, 1.32 m and a steady 0.24 m while the tank holds 1.46 m
        expect(convert(reading(-110, 0, 1), state)).toStrictEqual({});
        expect(convert(reading(132, 66, 0), state)).toStrictEqual({});
        expect(convert(reading(500, 100, 2), state)).toStrictEqual({});
        expect(convert(reading(24, 12, 1), state)).toStrictEqual({});
        expect(convert([tuya.dpValueFromNumberValue(22, 12)], state)).toStrictEqual({});

        // The real level changing gradually still goes through.
        expect(convert(reading(144, 72, 0), state)).toStrictEqual({liquid_depth: 1.44, liquid_level_percent: 72, liquid_state: "normal"});
        expect(convert([tuya.dpValueFromNumberValue(22, 72)], state)).toStrictEqual({liquid_level_percent: 72});
    });

    it("holds back a liquid state that doesn't match the level", async () => {
        const {convert} = await setup();
        const withSets = {...state, liquid_depth: 1.4, liquid_level_percent: 70, min_set: 64, max_set: 100};
        expect(convert([tuya.dpValueFromEnum(1, 2)], withSets)).toStrictEqual({});
        expect(convert([tuya.dpValueFromEnum(1, 1)], withSets)).toStrictEqual({});
        expect(convert([tuya.dpValueFromEnum(1, 0)], withSets)).toStrictEqual({liquid_state: "normal"});

        // A real crossing: the state comes before the level, and is published with it.
        const nearMin = {...withSets, liquid_depth: 1.3, liquid_level_percent: 66};
        expect(convert([tuya.dpValueFromEnum(1, 1)], nearMin)).toStrictEqual({});
        expect(convert([tuya.dpValueFromNumberValue(2, 126), tuya.dpValueFromNumberValue(22, 63)], nearMin)).toStrictEqual({
            liquid_depth: 1.26,
            liquid_level_percent: 63,
            liquid_state: "low",
        });
    });

    it.each([[{}], [{filter_level_jumps: false}]])("lets level jumps through when filter_level_jumps is not enabled (%o)", async (options) => {
        const {convert} = await setup();
        expect(convert(reading(20, 10, 1), state, options)).toStrictEqual({liquid_depth: 0.2, liquid_level_percent: 10, liquid_state: "low"});
        expect(convert([tuya.dpValueFromNumberValue(22, 12)], state, options)).toStrictEqual({liquid_level_percent: 12});
        // Readings outside the tank are still dropped.
        expect(convert(reading(-110, 0, 1), state, options)).toStrictEqual({});
        expect(convert(reading(500, 100, 2), state, options)).toStrictEqual({});
    });

    it("ignores installation_height on the ME202WZ, which does not expose it", async () => {
        const {convert} = await setup("_TZE284_mxujdmxo");
        const me202wz = {liquid_depth: 1.19, liquid_level_percent: 94, installation_height: 0.17, liquid_depth_max: 1.26};
        expect(convert(reading(40, 32, 1), me202wz, {})).toStrictEqual({liquid_depth: 0.4, liquid_level_percent: 32, liquid_state: "low"});
        expect(convert(reading(-110, 0, 1), me202wz, {})).toStrictEqual({});
    });

    it("computes the percentage on the ME202WZ, which never reports DP 22", async () => {
        const {convert} = await setup("_TZE284_mxujdmxo");
        const me202wz = {liquid_depth: 1.19, liquid_level_percent: 94, liquid_depth_max: 1.26};
        // The ME202WZ only reports the depth (DP 2)
        expect(convert([tuya.dpValueFromNumberValue(2, 115)], me202wz, {})).toStrictEqual({liquid_depth: 1.15, liquid_level_percent: 91});
        // A stale DP 22 is ignored
        expect(convert([tuya.dpValueFromNumberValue(2, 40), tuya.dpValueFromNumberValue(22, 94)], me202wz, {})).toStrictEqual({
            liquid_depth: 0.4,
            liquid_level_percent: 32,
        });
        // Capped at 100 %
        expect(convert([tuya.dpValueFromNumberValue(2, 127)], me202wz, {})).toStrictEqual({liquid_depth: 1.27, liquid_level_percent: 100});
        // No percentage until liquid_depth_max is known
        expect(convert([tuya.dpValueFromNumberValue(2, 115)], {}, {})).toStrictEqual({liquid_depth: 1.15});
    });

    it("accepts a sudden change once it has been read steadily for 12 hours", async () => {
        const {convert} = await setup();
        vi.useFakeTimers();
        try {
            expect(convert(reading(20, 10, 1), state)).toStrictEqual({});
            vi.advanceTimersByTime(60 * 60 * 1000);
            expect(convert(reading(21, 10, 1), state)).toStrictEqual({});
            // A reading of the old level in between restarts the wait.
            expect(convert(reading(146, 73, 0), state)).toStrictEqual({liquid_depth: 1.46, liquid_level_percent: 73, liquid_state: "normal"});
            expect(convert(reading(20, 10, 1), state)).toStrictEqual({});
            vi.advanceTimersByTime(11 * 60 * 60 * 1000);
            expect(convert(reading(20, 10, 1), state)).toStrictEqual({});
            vi.advanceTimersByTime(60 * 60 * 1000);
            expect(convert(reading(20, 10, 1), state)).toStrictEqual({liquid_depth: 0.2, liquid_level_percent: 10, liquid_state: "low"});
        } finally {
            vi.useRealTimers();
        }
    });
});

describe("thermostatScheduleDayMultiDP_TRV602Z", () => {
    const converter = tuya.valueConverter.thermostatScheduleDayMultiDP_TRV602Z;
    // Factory default schedule of a TRV602Z (_TZE204_qyr2m29i): the third byte of every slot is the preset
    // (2 = eco, 3 = comfort) * 16.
    const text = "06:00/20.0/3 08:00/15.0/2 12:00/20.0/3 14:00/15.0/2 18:00/20.0/3 22:00/15.0/2";
    const bytes = [193, 104, 48, 200, 193, 224, 32, 150, 194, 208, 48, 200, 195, 72, 32, 150, 196, 56, 48, 200, 197, 40, 32, 150];

    it("writes the preset of each slot as the third byte", () => {
        expect(converter.to(text)).toStrictEqual(bytes);
    });

    it("reads the preset of each slot", () => {
        expect(converter.from([5, ...bytes] as unknown as string)).toStrictEqual(text);
    });

    it("adds the day number in front of the slots", () => {
        expect(tuya.valueConverter.thermostatScheduleDayMultiDP_TRV602Z_WithDayNumber(7).to(text)).toStrictEqual([7, ...bytes]);
    });

    it.each([
        ["a preset that puts the TRV in antifreeze", "06:00/20.0/4 08:00/15.0/2 12:00/20.0/3 14:00/15.0/2 18:00/20.0/3 22:00/15.0/2"],
        ["no preset", "06:00/20.0 08:00/15.0/2 12:00/20.0/3 14:00/15.0/2 18:00/20.0/3 22:00/15.0/2"],
        ["fewer than 6 slots", "06:00/20.0/3 08:00/15.0/2"],
    ])("rejects %s", (_name, value) => {
        expect(() => converter.to(value)).toThrow();
    });
});

describe("thermostatScheduleDayMultiDP configurable temperatures", () => {
    it("supports a custom maximum temperature", () => {
        const converter = tuya.valueConverter.thermostatScheduleDayMultiDPWithDayNumber(7, 4, {maxTemperature: 45});
        const text = "06:00/5.0 10:30/20.0 13:30/35.5 17:30/45.0";
        const bytes = [7, 6, 0, 0, 50, 10, 30, 0, 200, 13, 30, 1, 99, 17, 30, 1, 194];
        expect(converter.to(text)).toStrictEqual(bytes);
        expect(converter.from(bytes as unknown as string)).toStrictEqual(text);
        expect(() => converter.to("06:00/5 10:30/20 13:30/35.5 17:30/45.5")).toThrow("Invalid hour, minute or temperature");
    });

    it("supports a custom scale and minimum temperature", () => {
        const converter = tuya.valueConverter.thermostatScheduleDayMultiDPWithDayNumber(1, 4, {scale: 1, minTemperature: 32, maxTemperature: 104});
        const text = "06:00/32.0 10:30/68.0 13:30/100.0 17:30/104.0";
        const bytes = [1, 6, 0, 0, 32, 10, 30, 0, 68, 13, 30, 0, 100, 17, 30, 0, 104];
        expect(converter.to(text)).toStrictEqual(bytes);
        expect(converter.from(bytes as unknown as string)).toStrictEqual(text);
        expect(() => converter.to("06:00/31 10:30/68 13:30/100 17:30/104")).toThrow("Invalid hour, minute or temperature");
    });
});

describe("Zemismart ZM25TQ", () => {
    const VALUE = 2;
    const ENUM = 4;
    let nextIeeeAddr = 0x1000;

    const setup = async (args: {manufacturerName?: string; options?: KeyValueAny; state?: KeyValueAny} = {}) => {
        const {manufacturerName = "_TZE200_fzo2pocs", options = {}, state = {}} = args;
        const device = mockDevice({modelID: "TS0601", manufacturerName, endpoints: [{ID: 1}], ieeeAddr: `0x${(nextIeeeAddr++).toString(16)}`});
        const definition = (await findByDevice(device)) as Definition;
        const endpoint = device.getEndpoint(1);
        const publish = vi.fn();
        const report = (dp: number, value: number) =>
            tuya.fz.datapoints.convert(
                definition,
                {
                    data: {
                        dpValues: [
                            dp === 3 ? {dp, datatype: VALUE, data: Buffer.from([0, 0, 0, value])} : {dp, datatype: ENUM, data: Buffer.from([value])},
                        ],
                    },
                    device,
                    endpoint,
                    meta: {},
                    type: "commandDataReport",
                } as never,
                publish,
                options,
                {state, device, deviceExposesChanged: () => {}},
            );
        const set = (key: string, value: unknown) =>
            tuya.tz.datapoints.convertSet(endpoint, key, value, {
                message: {[key]: value},
                device,
                mapped: definition,
                options,
                state,
                publish,
                endpoint_name: undefined,
            } as Tz.Meta);
        const sent = () => (endpoint.command as ReturnType<typeof vi.fn>).mock.calls.at(-1)[2].dpValues[0];
        return {definition, report, set, sent, publish};
    };

    it("is not inverted by default", async () => {
        const {report, set, sent} = await setup();
        await set("position", 30);
        expect(sent()).toStrictEqual({dp: 2, datatype: VALUE, data: Buffer.from([0, 0, 0, 30])});
        expect(report(3, 0)).toStrictEqual({position: 0, state: "CLOSE", running: false, motor_state: "stopped"});
        expect(report(3, 100)).toStrictEqual({position: 100, state: "OPEN", running: false, motor_state: "stopped"});
    });

    it("swaps position and direction with invert_cover", async () => {
        const {report, set, sent} = await setup({options: {invert_cover: true}});
        await set("position", 30);
        expect(sent()).toStrictEqual({dp: 2, datatype: VALUE, data: Buffer.from([0, 0, 0, 70])});
        await set("state", "OPEN");
        expect(sent()).toStrictEqual({dp: 1, datatype: ENUM, data: Buffer.from([2])});
        expect(report(7, 1)).toMatchObject({state: "OPEN", running: true, motor_state: "opening"});
        expect(report(3, 0)).toMatchObject({position: 100, state: "OPEN"});
    });

    it("sends OPEN and CLOSE on DP1", async () => {
        const {set, sent} = await setup();
        await set("state", "OPEN");
        expect(sent()).toStrictEqual({dp: 1, datatype: ENUM, data: Buffer.from([0])});
        await set("state", "CLOSE");
        expect(sent()).toStrictEqual({dp: 1, datatype: ENUM, data: Buffer.from([2])});
    });

    it("rounds to 10% steps only for _TZE200_fzo2pocs", async () => {
        const tze200 = await setup();
        await tze200.set("position", 27);
        expect(tze200.sent().data).toStrictEqual(Buffer.from([0, 0, 0, 30]));
        expect(tze200.report(3, 27)).toMatchObject({position: 30});

        const tze284 = await setup({manufacturerName: "_TZE284_fzo2pocs"});
        await tze284.set("position", 27);
        expect(tze284.sent().data).toStrictEqual(Buffer.from([0, 0, 0, 27]));
        expect(tze284.report(3, 27)).toMatchObject({position: 27});
    });

    it("publishes the target and movement of a position command in one message", async () => {
        const {report, set, publish} = await setup({state: {position: 100}});
        expect(await set("position", 27)).toStrictEqual({state: {}});
        expect(publish).toHaveBeenCalledTimes(1);
        expect(publish).toHaveBeenCalledWith({position: 30, state: "CLOSE", running: true, motor_state: "closing"});
        // The DP2 echo doesn't publish anything
        expect(report(2, 30)).toStrictEqual({});
    });

    it("publishes the target and movement of OPEN and CLOSE in one message", async () => {
        const closing = await setup({state: {position: 100}});
        await closing.set("state", "CLOSE");
        expect(closing.publish).toHaveBeenCalledWith({position: 0, state: "CLOSE", running: true, motor_state: "closing"});

        const opening = await setup({state: {position: 0}});
        await opening.set("state", "OPEN");
        expect(opening.publish).toHaveBeenCalledWith({position: 100, state: "OPEN", running: true, motor_state: "opening"});
    });

    it("doesn't change position when movement is started by RF or manually", async () => {
        const {report, publish} = await setup({state: {position: 100}});
        expect(report(7, 1)).not.toHaveProperty("position");
        expect(publish).not.toHaveBeenCalled();
    });

    it("keeps moving when the current target is sent again", async () => {
        const {report, set, sent, publish} = await setup({state: {position: 80, running: true}});
        await set("position", 80);
        expect(sent().data).toStrictEqual(Buffer.from([0, 0, 0, 80]));
        expect(publish).not.toHaveBeenCalled();
        expect(report(7, 1)).toMatchObject({running: true, motor_state: "closing"});
    });

    it("publishes stopped for a command that doesn't move the motor", async () => {
        const {set, publish} = await setup({state: {position: 30}});
        await set("position", 27);
        expect(publish).toHaveBeenCalledWith({position: 30, state: "OPEN", running: false, motor_state: "stopped"});
    });

    it("clears running after a long timeout when a command doesn't result in a movement", async () => {
        vi.useFakeTimers();
        try {
            const {set, publish} = await setup({state: {position: 100}});
            await set("position", 50);
            publish.mockClear();
            vi.advanceTimersByTime(5 * 60 * 1000);
            expect(publish).toHaveBeenCalledWith({running: false, motor_state: "stopped"});
        } finally {
            vi.useRealTimers();
        }
    });

    it("only publishes STOP from DP1", async () => {
        const {report} = await setup();
        expect(report(1, 0)).toStrictEqual({});
        expect(report(1, 2)).toStrictEqual({});
        expect(report(1, 1)).toStrictEqual({state: "STOP", running: false, motor_state: "stopped"});
    });

    it("tracks a movement from DP7 until DP3", async () => {
        const {report} = await setup();
        expect(report(7, 0)).toStrictEqual({state: "OPEN", running: true, motor_state: "opening", work_state: "opening"});
        expect(report(7, 1)).toStrictEqual({state: "CLOSE", running: true, motor_state: "closing", work_state: "closing"});
        expect(report(3, 40)).toStrictEqual({position: 40, state: "OPEN", running: false, motor_state: "stopped"});
    });

    it("ignores DP7 after a command that doesn't move the motor", async () => {
        vi.useFakeTimers();
        try {
            const {report, set} = await setup({state: {position: 30}});
            await set("position", 27);
            expect(report(7, 1)).toStrictEqual({});
            // Movement started in another way (e.g. RF remote) is tracked again after a while
            vi.advanceTimersByTime(8001);
            expect(report(7, 1)).toMatchObject({running: true});
        } finally {
            vi.useRealTimers();
        }
    });

    it("tracks DP7 after a command that moves the motor", async () => {
        const {report, set} = await setup({state: {position: 30}});
        await set("position", 27);
        await set("position", 60);
        expect(report(7, 0)).toMatchObject({running: true, motor_state: "opening"});
    });

    it("publishes stopped directly on a STOP command", async () => {
        const {set, publish} = await setup();
        await set("state", "STOP");
        expect(publish).toHaveBeenCalledWith({state: "STOP", running: false, motor_state: "stopped"});
    });

    it("clears running after a long timeout when DP3 is missed, but not earlier", async () => {
        vi.useFakeTimers();
        try {
            const {report, publish} = await setup();
            report(7, 0);
            vi.advanceTimersByTime(4 * 60 * 1000);
            expect(publish).not.toHaveBeenCalled();
            vi.advanceTimersByTime(60 * 1000);
            expect(publish).toHaveBeenCalledWith({running: false, motor_state: "stopped"});
        } finally {
            vi.useRealTimers();
        }
    });

    it("doesn't fire the timeout after DP3", async () => {
        vi.useFakeTimers();
        try {
            const {report, publish} = await setup();
            report(7, 0);
            report(3, 100);
            vi.advanceTimersByTime(5 * 60 * 1000);
            expect(publish).not.toHaveBeenCalled();
        } finally {
            vi.useRealTimers();
        }
    });

    it("keeps the other features", async () => {
        const {definition, report, set, sent} = await setup();
        const names = definition.exposes.map((expose) => expose.name ?? expose.type).filter((name) => name !== "linkquality");
        expect(names).toStrictEqual([
            "cover",
            "running",
            "motor_state",
            "work_state",
            "motor_fault",
            "reverse_direction",
            "motor_working_mode",
            "upper_stroke_limit",
            "middle_stroke_limit",
            "lower_stroke_limit",
            "remote_pairing",
        ]);
        await set("upper_stroke_limit", "SET");
        expect(sent()).toStrictEqual({dp: 103, datatype: 1, data: Buffer.from([1])});
        expect(report(5, 1)).toStrictEqual({reverse_direction: "back"});
    });
});
