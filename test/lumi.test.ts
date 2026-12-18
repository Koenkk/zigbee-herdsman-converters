import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {Zcl} from "zigbee-herdsman";
import {findByDevice} from "../src/index";
import {fromZigbee, lumiModernExtend, numericAttributes2Payload, type TrvScheduleConfig, toZigbee, trv, w500Ntc} from "../src/lib/lumi";
import * as globalStore from "../src/lib/store";
import type {Definition, DefinitionExposesFunction, Expose, Fz, KeyValueAny, Tz, Zh} from "../src/lib/types";
import {mockDevice} from "./utils";

describe("lib/lumi", () => {
    describe("DS-K02D/DS-K02E wireless button actions", () => {
        const extend = lumiModernExtend.lumiAqaraH2EuShutterSwitchAction();
        const converter = extend.fromZigbee[0];
        const definition = {model: "DS-K02D/DS-K02E"} as Definition;

        const convert = (endpoint: number, data: Record<string, unknown>) =>
            // @ts-expect-error mock message
            converter.convert(definition, {endpoint: {ID: endpoint}, data}, vi.fn(), {}, {} as Fz.Meta);

        it.each([
            {endpoint: 3, value: 0, action: "hold_top_wireless_button"},
            {endpoint: 3, value: 1, action: "single_top_wireless_button"},
            {endpoint: 3, value: 2, action: "double_top_wireless_button"},
            {endpoint: 3, value: 255, action: "release_top_wireless_button"},
            {endpoint: 4, value: 0, action: "hold_bottom_wireless_button"},
            {endpoint: 4, value: 1, action: "single_bottom_wireless_button"},
            {endpoint: 4, value: 2, action: "double_bottom_wireless_button"},
            {endpoint: 4, value: 255, action: "release_bottom_wireless_button"},
        ])("converts endpoint $endpoint presentValue $value to $action", async ({endpoint, value, action}) => {
            expect(await convert(endpoint, {presentValue: value})).toStrictEqual({action});
        });

        it.each([1, 2, 5, 242])("ignores reports from endpoint %i", async (endpoint) => {
            for (const value of [0, 1, 2, 255]) {
                expect(await convert(endpoint, {presentValue: value})).toBeNull();
            }
        });

        it.each([3, 4])("ignores unknown or missing values on endpoint %i", async (endpoint) => {
            for (const value of [-1, 3, 254, 256, 1.5, undefined, null, "1", "toString"]) {
                expect(await convert(endpoint, {presentValue: value})).toBeNull();
            }
            expect(await convert(endpoint, {numberOfStates: 4})).toBeNull();
        });

        it("only handles attribute reports, not read responses", () => {
            expect(converter.cluster).toBe("genMultistateInput");
            expect(converter.type).toStrictEqual(["attributeReport"]);
        });

        it("restores all eight original action names", () => {
            expect(extend.exposes[0]).toMatchObject({
                property: "action",
                values: [
                    "hold_top_wireless_button",
                    "hold_bottom_wireless_button",
                    "single_top_wireless_button",
                    "single_bottom_wireless_button",
                    "double_top_wireless_button",
                    "double_bottom_wireless_button",
                    "release_top_wireless_button",
                    "release_bottom_wireless_button",
                ],
            });
        });

        it("keeps periodic presentValue reporting disabled on both wireless endpoints", async () => {
            const device = mockDevice({
                modelID: "lumi.switch.aeu003",
                endpoints: [{ID: 1, inputClusters: ["seMetering", "closuresWindowCovering"]}, {ID: 3}, {ID: 4}],
            });
            const coordinatorEndpoint = mockDevice({modelID: "coordinator", endpoints: [{ID: 1}]}).getEndpoint(1);
            const deviceDefinition = await findByDevice(device);

            await deviceDefinition.configure?.(device, coordinatorEndpoint, deviceDefinition);

            for (const endpoint of [3, 4]) {
                expect(device.getEndpoint(endpoint).configureReporting).toHaveBeenCalledWith("genMultistateInput", [
                    {attribute: "presentValue", minimumReportInterval: 0, maximumReportInterval: 65535, reportableChange: 1},
                ]);
            }
        });
    });

    describe("SP-EUC01 event mode", () => {
        it("enables event mode during configure", async () => {
            const device = mockDevice({modelID: "lumi.plug.maeu01", endpoints: [{ID: 1}]});
            const coordinatorEndpoint = mockDevice({modelID: "coordinator", endpoints: [{ID: 1}]}).getEndpoint(1);
            const definition = await findByDevice(device);

            await definition.configure?.(device, coordinatorEndpoint, definition);

            expect(device.getEndpoint(1).write).toHaveBeenCalledWith(
                "manuSpecificLumi",
                {mode: 1},
                {manufacturerCode: 0x115f, disableResponse: true},
            );
        });
    });

    describe("WSDCGQ12LM pressure", () => {
        const convert = async (data: KeyValueAny) => {
            const device = mockDevice(
                {
                    modelID: "lumi.sensor_ht.agl02",
                    endpoints: [{ID: 1, attributes: {msPressureMeasurement: {attributes: {scale: -1}}}}],
                },
                "EndDevice",
            );
            const definition = await findByDevice(device);
            const converter = definition.fromZigbee.find((c) => c.cluster === "msPressureMeasurement");
            // @ts-expect-error mock message
            return await converter.convert(definition, {data, endpoint: device.getEndpoint(1), device}, vi.fn(), {}, {device} as Fz.Meta);
        };

        it("uses the precise scaledValue when reported", async () => {
            const result = await convert({measuredValue: 1012, scale: -1, scaledValue: 10128});
            expect(result.pressure).toBeCloseTo(1012.8);
        });

        it("falls back to measuredValue", async () => {
            expect(await convert({measuredValue: 1012})).toStrictEqual({pressure: 1012});
        });
    });

    describe("LLKZMK12LM energy", () => {
        const convert = async (applicationVersion?: number, dateCode?: string) => {
            const device = mockDevice({modelID: "lumi.switch.acn047", endpoints: [{ID: 1}, {ID: 2}], applicationVersion});
            if (dateCode !== undefined) {
                device.dateCode = dateCode;
            }
            const definition = await findByDevice(device);
            return await numericAttributes2Payload(
                // @ts-expect-error mock message
                {data: {}, endpoint: device.getEndpoint(1), device},
                {device} as Fz.Meta,
                definition,
                {},
                {149: 10.6},
            );
        };

        it("converts Wh to kWh on firmware 27", async () => {
            const result = await convert(27, "20230606");
            expect(result.energy).toBeCloseTo(0.0106, 6);
            expect(result.consumption).toStrictEqual(result.energy);
        });

        it("keeps the kWh value on firmware 35", async () => {
            expect(await convert(35, "20260105")).toStrictEqual({energy: 10.6, consumption: 10.6});
        });

        it("keeps the kWh value when only the date code was refreshed after an OTA update", async () => {
            expect(await convert(27, "20260105")).toStrictEqual({energy: 10.6, consumption: 10.6});
        });

        it("converts Wh to kWh when the firmware is unknown", async () => {
            const result = await convert();
            expect(result.energy).toBeCloseTo(0.0106, 6);
        });
    });

    describe("FP310 presence reporting", () => {
        it("configures reporting for presence (0x0142)", async () => {
            const device = mockDevice(
                {
                    modelID: "lumi.sensor_occupy.acn1",
                    endpoints: [
                        {
                            ID: 1,
                            inputClusterIDs: [0xfcc0, 1024, 1029, 1026],
                        },
                    ],
                },
                "EndDevice",
            );
            const coordinatorEndpoint = mockDevice({modelID: "coordinator", endpoints: [{ID: 1}]}).getEndpoint(1);
            const definition = await findByDevice(device);

            await definition.configure?.(device, coordinatorEndpoint, definition);

            const endpoint = device.getEndpoint(1);
            expect(endpoint.bind).toHaveBeenCalledWith("manuSpecificLumi", coordinatorEndpoint);
            expect(endpoint.configureReporting).toHaveBeenCalledWith(
                "manuSpecificLumi",
                [{attribute: {ID: 0x0142, type: Zcl.DataType.UINT8}, minimumReportInterval: 0, maximumReportInterval: 3600, reportableChange: 1}],
                {manufacturerCode: 0x115f},
            );
        });
    });

    describe("Lumi cluster reporting configuration", () => {
        const configure = async (modelID: string, error: Error) => {
            const device = mockDevice({modelID, endpoints: [{ID: 1, inputClusterIDs: [0xfcc0, 1024, 1029, 1026]}]}, "EndDevice");
            const coordinatorEndpoint = mockDevice({modelID: "coordinator", endpoints: [{ID: 1}]}).getEndpoint(1);
            const definition = await findByDevice(device);
            vi.mocked(device.getEndpoint(1).configureReporting).mockRejectedValueOnce(error);
            return definition.configure?.(device, coordinatorEndpoint, definition);
        };

        it.each(["lumi.sensor_occupy.agl8", "lumi.sensor_occupy.acn1"])(
            "%s: newer firmware rejecting it does not fail configure",
            async (modelID) => {
                await expect(configure(modelID, new Zcl.StatusError(Zcl.Status.UNSUPPORTED_ATTRIBUTE))).resolves.toBeUndefined();
            },
        );

        it("other errors still fail configure", async () => {
            await expect(configure("lumi.sensor_occupy.agl8", new Error("Timeout"))).rejects.toThrow("Timeout");
        });
    });

    describe("PS-S04D battery", () => {
        it("decodes battery percentage (tag 24) and voltage (tag 23) from the 0x00F7 struct", () => {
            const extend = lumiModernExtend.lumiBattery({voltageAttribute: 0x0017, percentageAttribute: 0x0018});
            // tag 23 (0x17), uint16 (0x21) = 2916 mV; tag 24 (0x18), uint8 (0x20) = 97 %
            const data = Buffer.from([0x17, 0x21, 0x64, 0x0b, 0x18, 0x20, 0x61]);
            const result = extend.fromZigbee[0].convert(
                {model: "PS-S04D"} as Definition,
                // @ts-expect-error mock
                {data: {247: data}},
                null,
                null,
                null,
            );
            expect(result).toStrictEqual({battery: 97, voltage: 2916});
        });

        it("records when the 0x00F7 struct was last received, keeping the battery poll dormant while fresh", () => {
            const extend = lumiModernExtend.fp300BatteryPoll();
            const device = mockDevice({modelID: "lumi.sensor_occupy.agl8", endpoints: [{ID: 1}]}, "EndDevice");
            expect(globalStore.getValue(device, "lumi_struct_last_received")).toBeUndefined();
            const before = Date.now();
            extend.fromZigbee[0].convert(
                {model: "PS-S04D"} as Definition,
                // @ts-expect-error mock
                {data: {247: Buffer.from([0x17, 0x21, 0x64, 0x0b])}, device},
                null,
                null,
                null,
            );
            expect(globalStore.getValue(device, "lumi_struct_last_received")).toBeGreaterThanOrEqual(before);
        });

        it("does not take presence or PIR detection from the 0x00F7 struct", async () => {
            const device = mockDevice({modelID: "lumi.sensor_occupy.agl8", endpoints: [{ID: 1}]}, "EndDevice");
            const definition = await findByDevice(device);
            // 0x00F7 read response from firmware 0.0.0_6542, received while the device reported presence (0x0142) = 1:
            // tag 100 = 0, tag 101 = 2, tag 103 = 0
            const struct = Buffer.from([
                5, 33, 2, 0, 10, 33, 73, 229, 12, 32, 10, 13, 35, 42, 65, 0, 0, 19, 32, 0, 23, 33, 196, 11, 24, 32, 100, 28, 16, 0, 100, 32, 0, 101,
                32, 2, 103, 32, 0,
            ]);
            const convert = (data: KeyValueAny) =>
                // @ts-expect-error mock
                fromZigbee.lumi_specific.convert(definition, {data, device, endpoint: device.getEndpoint(1)}, null, {}, {device});

            const structPayload = await convert({247: struct});
            expect(structPayload).not.toHaveProperty("presence");
            expect(structPayload).not.toHaveProperty("pir_detection");
            expect(structPayload).not.toHaveProperty("state");
            expect(await convert({322: 1})).toStrictEqual({presence: true});
            expect(await convert({322: 0})).toStrictEqual({presence: false});
        });
    });

    describe("WP-P09D optional exposes", () => {
        const properties = (extend: {exposes: unknown[]}) => (extend.exposes as {property: string}[]).map((e) => e.property);

        it("keeps device_temperature and power_outage_count on lumiOnOff by default", () => {
            expect(properties(lumiModernExtend.lumiOnOff())).toEqual(expect.arrayContaining(["device_temperature", "power_outage_count"]));
        });

        it("drops only the exposes that are turned off on lumiOnOff", () => {
            const props = properties(lumiModernExtend.lumiOnOff({deviceTemperature: false}));
            expect(props).not.toContain("device_temperature");
            expect(props).toContain("power_outage_count");
        });

        it("still publishes the full lumi_specific payload when an expose is turned off", async () => {
            const extend = lumiModernExtend.lumiOnOff({deviceTemperature: false});
            const converter = extend.fromZigbee.find(({cluster}) => cluster === "manuSpecificLumi");
            expect(converter).toBeDefined();
            // tag 3 (0x03), int8 (0x28) = 31 degrees device temperature
            const result = await converter?.convert(
                {model: "WP-P09D"} as Definition,
                // @ts-expect-error mock
                {data: {247: Buffer.from([0x03, 0x28, 0x1f])}, device: mockDevice({modelID: "lumi.plug.aeu002", endpoints: [{ID: 1}]})},
                null,
                {},
                {} as Fz.Meta,
            );
            expect(result).toMatchObject({device_temperature: 31});
        });

        it("keeps energy, voltage and current on lumiElectricityMeter by default", () => {
            expect(properties(lumiModernExtend.lumiElectricityMeter())).toStrictEqual(["energy", "voltage", "current"]);
        });

        it("drops only the exposes that are turned off on lumiElectricityMeter", () => {
            expect(properties(lumiModernExtend.lumiElectricityMeter({voltage: false}))).toStrictEqual(["energy", "current"]);
        });
    });

    describe("lumiChildLock", () => {
        it("uses the standard LOCK/UNLOCK values on attribute 0x0285", async () => {
            const extend = lumiModernExtend.lumiChildLock();
            expect(extend.exposes[0]).toMatchObject({property: "child_lock", value_on: "LOCK", value_off: "UNLOCK"});

            const result = await extend.fromZigbee[0].convert(
                {model: "WP-P09D"} as Definition,
                // @ts-expect-error mock
                // 645 = attribute 0x0285
                {data: {645: 1}, device: mockDevice({modelID: "lumi.plug.aeu002", endpoints: [{ID: 1}]})},
                null,
                {},
                {} as Fz.Meta,
            );
            expect(result).toStrictEqual({child_lock: "LOCK"});
        });
    });

    describe("ZNYB01LM bathroom heater", () => {
        const definition = {model: "ZNYB01LM"} as Definition;
        const extend = lumiModernExtend.lumiBathroomHeaterT1();
        const manufacturerOptions = {manufacturerCode: 0x115f, disableDefaultResponse: true};

        const convertFromYuba = async (data: Record<string | number, unknown>) => {
            const converter = extend.fromZigbee?.find(({cluster}) => cluster === "manuSpecificLumi");
            expect(converter).toBeDefined();
            return await converter?.convert(definition, {data} as never, vi.fn(), {}, {} as Fz.Meta);
        };

        const getToZigbee = (key: string) => {
            const converter = extend.toZigbee?.find(({key: keys}) => keys.includes(key));
            if (!converter) throw new Error(`Missing toZigbee converter for ${key}`);
            return converter;
        };

        const createContext = (readResponse: Record<string | number, unknown> = {}, state: Record<string, unknown> = {}) => {
            const read = vi.fn(async () => readResponse);
            const device = mockDevice({modelID: "lumi.bhf_light.acn001", endpoints: [{ID: 1, read}]});
            const meta: Tz.Meta = {
                state,
                device,
                message: {},
                mapped: definition,
                options: {},
                publish: vi.fn(),
                endpoint_name: null,
            };
            return {device, endpoint: device.endpoints[0], meta, read};
        };

        it.each([
            {
                packed: "0x0a280c35100cfffd",
                expected: {
                    current_heating_setpoint: 26,
                    local_temperature: 31.25,
                    heater_power: true,
                    operating_mode: "warm",
                    system_mode: "heat",
                    running_state: "heat",
                    fan_mode: "low",
                    swing_mode: "on",
                },
            },
            {
                packed: "0xffffffff131dfffe",
                expected: {
                    heater_power: true,
                    operating_mode: "dry",
                    system_mode: "dry",
                    running_state: "fan_only",
                    fan_mode: "medium",
                    swing_mode: "off",
                },
            },
            {
                packed: "0xffffffff142cffff",
                expected: {
                    heater_power: true,
                    operating_mode: "fan_only",
                    system_mode: "fan_only",
                    running_state: "fan_only",
                    fan_mode: "high",
                    swing_mode: "on",
                },
            },
            {
                packed: "0xffffffff150dfffd",
                expected: {
                    heater_power: true,
                    operating_mode: "exhaust",
                    system_mode: "fan_only",
                    running_state: "fan_only",
                    fan_mode: "low",
                    swing_mode: "off",
                },
            },
            {
                packed: "0xffffffff0ffffffc",
                expected: {heater_power: false, operating_mode: "off", system_mode: "off", running_state: "idle", swing_mode: "off"},
            },
        ])("decodes packed state $packed", async ({packed, expected}) => {
            expect(await convertFromYuba({591: packed})).toStrictEqual(expected);
        });

        it("decodes packed state from the Lumi heartbeat", async () => {
            const packed = 0x0a280c35100cfffdn;
            const bytes = Buffer.alloc(10);
            bytes[0] = 0x78;
            bytes[1] = 0x27;
            bytes.writeBigUInt64LE(packed, 2);

            expect(await convertFromYuba({247: bytes})).toMatchObject({
                current_heating_setpoint: 26,
                local_temperature: 31.25,
                operating_mode: "warm",
                fan_mode: "low",
                swing_mode: "on",
            });
        });

        it("decodes private configuration attributes", async () => {
            const schedule = (435 << 16) | 1290;
            expect(
                await convertFromYuba({
                    598: 0,
                    599: schedule,
                    702: 1,
                    1304: 0x21c4ec,
                }),
            ).toStrictEqual({
                mute_prompt_tone: "OFF",
                mute_prompt_start_time: "21:30",
                mute_prompt_end_time: "07:15",
                constant_temperature_mode: "ON",
                night_light_mode: "ON",
            });
        });

        it("writes target temperature using the Aqara packed command", async () => {
            const {endpoint, meta} = createContext();
            const result = await getToZigbee("current_heating_setpoint").convertSet?.(endpoint, "current_heating_setpoint", 26, meta);

            expect(endpoint.write).toHaveBeenCalledWith("manuSpecificLumi", {591: {value: 0x0a28ffffffffffffn, type: 0x27}}, manufacturerOptions);
            expect(result).toStrictEqual({state: {current_heating_setpoint: 26}});
        });

        it.each([
            ["warm", 0xffffffff10ffffffn],
            ["dry", 0xffffffff13ffffffn],
            ["fan_only", 0xffffffff14ffffffn],
            ["exhaust", 0xffffffff15ffffffn],
            ["off", 0xffffffff0ffffffcn],
        ])("writes operating mode %s", async (mode, packed) => {
            const {endpoint, meta} = createContext();
            await getToZigbee("operating_mode").convertSet?.(endpoint, "operating_mode", mode, meta);
            expect(endpoint.write).toHaveBeenCalledWith("manuSpecificLumi", {591: {value: packed, type: 0x27}}, manufacturerOptions);
        });

        it("preserves swing mode when changing fan speed", async () => {
            const {endpoint, meta} = createContext({591: "0xffffffffff0cfffd"});
            await getToZigbee("fan_mode").convertSet?.(endpoint, "fan_mode", "high", meta);

            expect(endpoint.read).toHaveBeenCalledWith("manuSpecificLumi", [591], {manufacturerCode: 0x115f});
            expect(endpoint.write).toHaveBeenCalledWith("manuSpecificLumi", {591: {value: 0xffffffffff2cffffn, type: 0x27}}, manufacturerOptions);
        });

        it("preserves fan speed when changing swing mode", async () => {
            const {endpoint, meta} = createContext({591: "0xffffffffff1dfffe"});
            await getToZigbee("swing_mode").convertSet?.(endpoint, "swing_mode", "on", meta);

            expect(endpoint.write).toHaveBeenCalledWith("manuSpecificLumi", {591: {value: 0xffffffffff1cfffen, type: 0x27}}, manufacturerOptions);
        });

        it("preserves the night-light schedule when toggling it", async () => {
            const {endpoint, meta} = createContext({1304: 0x21c4ed});
            await getToZigbee("night_light_mode").convertSet?.(endpoint, "night_light_mode", "ON", meta);

            expect(endpoint.write).toHaveBeenCalledWith("manuSpecificLumi", {1304: {value: 0x21c4ec, type: 0x23}}, manufacturerOptions);
        });

        it("preserves mute end time when changing mute start time", async () => {
            const currentSchedule = (435 << 16) | 1260;
            const {endpoint, meta} = createContext({599: currentSchedule});
            await getToZigbee("mute_prompt_start_time").convertSet?.(endpoint, "mute_prompt_start_time", "22:05", meta);

            expect(endpoint.write).toHaveBeenCalledWith("manuSpecificLumi", {599: {value: (435 << 16) | 1325, type: 0x23}}, manufacturerOptions);
        });

        it.each([15, 46])("rejects target temperature %d", async (temperature) => {
            const {endpoint, meta} = createContext();
            await expect(
                getToZigbee("current_heating_setpoint").convertSet?.(endpoint, "current_heating_setpoint", temperature, meta),
            ).rejects.toThrow("between 16 and 45");
        });

        it("rejects invalid mute time", async () => {
            const {endpoint, meta} = createContext({599: 0});
            await expect(getToZigbee("mute_prompt_start_time").convertSet?.(endpoint, "mute_prompt_start_time", "24:00", meta)).rejects.toThrow(
                "HH:MM",
            );
        });

        it("reads current temperature from the packed state", async () => {
            const {endpoint, meta} = createContext();
            await getToZigbee("local_temperature").convertGet?.(endpoint, "local_temperature", meta);

            expect(endpoint.read).toHaveBeenCalledWith("manuSpecificLumi", [591], {manufacturerCode: 0x115f});
        });

        it("reads private state during configuration", async () => {
            const {device, endpoint} = createContext();
            await extend.configure?.[0](device, endpoint, definition);

            expect(endpoint.read).toHaveBeenCalledTimes(1);
            expect(endpoint.read).toHaveBeenCalledWith("manuSpecificLumi", [591, 598, 599, 702, 1304], {manufacturerCode: 0x115f});
        });
    });

    describe("RTCZCGQ11LM configured regions", () => {
        const createPresenceMeta = (state = {}): {device: ReturnType<typeof mockDevice>; meta: Tz.Meta} => {
            const device = mockDevice({modelID: "lumi.motion.ac01", endpoints: [{ID: 1}]});
            const definition = {model: "RTCZCGQ11LM"} as Definition;

            return {
                device,
                meta: {
                    state,
                    device,
                    message: null,
                    mapped: definition,
                    options: null,
                    publish: null,
                    endpoint_name: null,
                },
            };
        };

        it("returns configured_regions after a region upsert", async () => {
            const {device, meta} = createPresenceMeta({
                configured_regions: JSON.stringify([{region_id: 5, zones: [{x: 4, y: 7}]}]),
            });

            const result = await toZigbee.lumi_presence_region_upsert.convertSet(
                device.endpoints[0],
                "region_upsert",
                {
                    region_id: 1,
                    zones: [
                        {x: 2, y: 1},
                        {x: 1, y: 1},
                        {x: 4, y: 3},
                    ],
                },
                meta,
            );

            expect(device.endpoints[0].write).toHaveBeenCalledWith(
                "manuSpecificLumi",
                {
                    336: {
                        value: new Uint8Array([1, 1, 3, 8, 0, 0, 0xff]),
                        type: 0x41,
                    },
                },
                {manufacturerCode: 0x115f},
            );
            expect(result).toStrictEqual({
                state: {
                    configured_regions: "1: y1=x1-2; y3=x4 (3 zones) | 5: y7=x4 (1 zones)",
                },
            });
        });

        it("returns configured_regions after a region delete", async () => {
            const {device, meta} = createPresenceMeta({
                configured_regions: "1: y1=x1 (1 zones) | 5: y7=x4 (1 zones)",
            });

            const result = await toZigbee.lumi_presence_region_delete.convertSet(device.endpoints[0], "region_delete", {region_id: 5}, meta);

            expect(device.endpoints[0].write).toHaveBeenCalledWith(
                "manuSpecificLumi",
                {
                    336: {
                        value: new Uint8Array([3, 5, 0, 0, 0, 0, 0]),
                        type: 0x41,
                    },
                },
                {manufacturerCode: 0x115f},
            );
            expect(result).toStrictEqual({
                state: {
                    configured_regions: "1: y1=x1 (1 zones)",
                },
            });
        });
    });

    describe("ZNCLBL01LM terminal position readback", () => {
        const znclbl01lmDefinition = {model: "ZNCLBL01LM"} as Definition;

        const createCurtainMessage = () => {
            const device = mockDevice({modelID: "lumi.curtain.acn003", endpoints: [{ID: 1}]});
            const msg = {data: {}, device, endpoint: device.endpoints[0]} as Fz.Message<"manuSpecificLumi", undefined, "attributeReport">;

            return {device, msg};
        };

        beforeEach(() => {
            globalStore.clear();
        });

        it.each([
            {invert_cover: false, attr107Position: 99, expectedPosition: 99, expectedState: "OPEN"},
            {invert_cover: true, attr107Position: 1, expectedPosition: 99, expectedState: "CLOSE"},
        ])(
            "uses attr 107 for movement updates when invert_cover=$invert_cover",
            async ({invert_cover, attr107Position, expectedPosition, expectedState}) => {
                const {msg} = createCurtainMessage();

                const payload = await numericAttributes2Payload(msg, {} as Fz.Meta, znclbl01lmDefinition, {invert_cover}, {107: attr107Position});

                expect(payload).toStrictEqual({position: expectedPosition, state: expectedState});
            },
        );

        it.each([
            {invert_cover: false, staleTerminalPosition: 99},
            {invert_cover: true, staleTerminalPosition: 1},
        ])("ignores attr 107 in a same-message stop payload when invert_cover=$invert_cover", async ({invert_cover, staleTerminalPosition}) => {
            const {device, msg} = createCurtainMessage();

            const stoppedPayload = await numericAttributes2Payload(
                msg,
                {} as Fz.Meta,
                znclbl01lmDefinition,
                {invert_cover},
                {107: staleTerminalPosition, 1057: 2},
            );

            expect(stoppedPayload).toMatchObject({motor_state: "stopped", running: false});
            expect(stoppedPayload).not.toHaveProperty("position");
            expect(device.endpoints[0].read).toHaveBeenCalledWith("closuresWindowCovering", ["currentPositionLiftPercentage"]);

            const stalePayload = await numericAttributes2Payload(
                msg,
                {} as Fz.Meta,
                znclbl01lmDefinition,
                {invert_cover},
                {107: staleTerminalPosition},
            );

            expect(stalePayload).toStrictEqual({});
        });

        it("reads final position only when changing to stopped", async () => {
            const {device, msg} = createCurtainMessage();

            await numericAttributes2Payload(msg, {} as Fz.Meta, znclbl01lmDefinition, {invert_cover: false}, {1057: 2});

            await numericAttributes2Payload(msg, {} as Fz.Meta, znclbl01lmDefinition, {invert_cover: false}, {1057: 2});

            expect(device.endpoints[0].read).toHaveBeenCalledTimes(1);
        });

        it.each([
            {
                invert_cover: false,
                runningStateValue: 1,
                resumedAttr107Position: 80,
                expectedPayload: {position: 80, state: "OPEN", motor_state: "opening", running: true},
            },
            {
                invert_cover: true,
                runningStateValue: 0,
                resumedAttr107Position: 20,
                expectedPayload: {position: 80, state: "CLOSE", motor_state: "opening", running: true},
            },
        ])(
            "uses attr 107 in the first same-message resume payload when invert_cover=$invert_cover",
            async ({invert_cover, runningStateValue, resumedAttr107Position, expectedPayload}) => {
                const {device, msg} = createCurtainMessage();

                await numericAttributes2Payload(msg, {} as Fz.Meta, znclbl01lmDefinition, {invert_cover}, {1057: 2});

                const resumedPayload = await numericAttributes2Payload(
                    msg,
                    {} as Fz.Meta,
                    znclbl01lmDefinition,
                    {invert_cover},
                    {107: resumedAttr107Position, 1057: runningStateValue},
                );

                expect(resumedPayload).toStrictEqual(expectedPayload);
                expect(device.endpoints[0].read).toHaveBeenCalledTimes(1);
            },
        );

        it.each([
            {
                invert_cover: false,
                readbackPosition: 37,
                staleTerminalPosition: 99,
                expectedReadbackPayload: {position: 37, state: "OPEN"},
            },
            {
                invert_cover: true,
                readbackPosition: 37,
                staleTerminalPosition: 1,
                expectedReadbackPayload: {position: 63, state: "CLOSE"},
            },
        ])(
            "keeps attr 107 ignored after readback while stopped when invert_cover=$invert_cover",
            async ({invert_cover, readbackPosition, staleTerminalPosition, expectedReadbackPayload}) => {
                const {device, msg} = createCurtainMessage();

                await numericAttributes2Payload(msg, {} as Fz.Meta, znclbl01lmDefinition, {invert_cover}, {1057: 2});

                const readbackPayload = fromZigbee.lumi_curtain_position_tilt.convert(
                    znclbl01lmDefinition,
                    {
                        data: {currentPositionLiftPercentage: readbackPosition},
                        endpoint: device.endpoints[0],
                    } as Fz.Message<"closuresWindowCovering", undefined, "readResponse">,
                    null,
                    {invert_cover},
                    {} as Fz.Meta,
                );

                expect(readbackPayload).toStrictEqual(expectedReadbackPayload);

                const lateAttr107Payload = await numericAttributes2Payload(
                    msg,
                    {} as Fz.Meta,
                    znclbl01lmDefinition,
                    {invert_cover},
                    {107: staleTerminalPosition},
                );

                expect(lateAttr107Payload).toStrictEqual({});
            },
        );

        it.each([
            {invert_cover: false, terminalReadbackPosition: 100, adjacentReadbackPosition: 99, expectedPayload: {position: 100, state: "OPEN"}},
            {invert_cover: false, terminalReadbackPosition: 100, adjacentReadbackPosition: 98, expectedPayload: {position: 100, state: "OPEN"}},
            {invert_cover: false, terminalReadbackPosition: 0, adjacentReadbackPosition: 1, expectedPayload: {position: 0, state: "CLOSE"}},
            {invert_cover: false, terminalReadbackPosition: 0, adjacentReadbackPosition: 2, expectedPayload: {position: 0, state: "CLOSE"}},
            {invert_cover: true, terminalReadbackPosition: 0, adjacentReadbackPosition: 1, expectedPayload: {position: 100, state: "CLOSE"}},
            {invert_cover: true, terminalReadbackPosition: 0, adjacentReadbackPosition: 2, expectedPayload: {position: 100, state: "CLOSE"}},
            {invert_cover: true, terminalReadbackPosition: 100, adjacentReadbackPosition: 99, expectedPayload: {position: 0, state: "OPEN"}},
            {invert_cover: true, terminalReadbackPosition: 100, adjacentReadbackPosition: 98, expectedPayload: {position: 0, state: "OPEN"}},
        ])(
            "normalizes adjacent terminal readback while stopped when invert_cover=$invert_cover",
            async ({invert_cover, terminalReadbackPosition, adjacentReadbackPosition, expectedPayload}) => {
                const {device, msg} = createCurtainMessage();

                await numericAttributes2Payload(msg, {} as Fz.Meta, znclbl01lmDefinition, {invert_cover}, {1057: 2});

                fromZigbee.lumi_curtain_position_tilt.convert(
                    znclbl01lmDefinition,
                    {
                        data: {currentPositionLiftPercentage: terminalReadbackPosition},
                        endpoint: device.endpoints[0],
                    } as Fz.Message<"closuresWindowCovering", undefined, "readResponse">,
                    null,
                    {invert_cover},
                    {} as Fz.Meta,
                );

                const adjacentReadbackPayload = fromZigbee.lumi_curtain_position_tilt.convert(
                    znclbl01lmDefinition,
                    {
                        data: {currentPositionLiftPercentage: adjacentReadbackPosition},
                        endpoint: device.endpoints[0],
                    } as Fz.Message<"closuresWindowCovering", undefined, "readResponse">,
                    null,
                    {invert_cover},
                    {} as Fz.Meta,
                );

                expect(adjacentReadbackPayload).toStrictEqual(expectedPayload);
            },
        );

        it.each([
            {invert_cover: false, adjacentReadbackPosition: 99, expectedPayload: {position: 99, state: "OPEN"}},
            {invert_cover: false, adjacentReadbackPosition: 98, expectedPayload: {position: 98, state: "OPEN"}},
            {invert_cover: false, adjacentReadbackPosition: 1, expectedPayload: {position: 1, state: "OPEN"}},
            {invert_cover: false, adjacentReadbackPosition: 2, expectedPayload: {position: 2, state: "OPEN"}},
            {invert_cover: true, adjacentReadbackPosition: 1, expectedPayload: {position: 99, state: "CLOSE"}},
            {invert_cover: true, adjacentReadbackPosition: 2, expectedPayload: {position: 98, state: "CLOSE"}},
            {invert_cover: true, adjacentReadbackPosition: 99, expectedPayload: {position: 1, state: "CLOSE"}},
            {invert_cover: true, adjacentReadbackPosition: 98, expectedPayload: {position: 2, state: "CLOSE"}},
        ])(
            "keeps adjacent readback unchanged without a previous terminal endpoint when invert_cover=$invert_cover",
            async ({invert_cover, adjacentReadbackPosition, expectedPayload}) => {
                const {device, msg} = createCurtainMessage();

                await numericAttributes2Payload(msg, {} as Fz.Meta, znclbl01lmDefinition, {invert_cover}, {1057: 2});

                const adjacentReadbackPayload = fromZigbee.lumi_curtain_position_tilt.convert(
                    znclbl01lmDefinition,
                    {
                        data: {currentPositionLiftPercentage: adjacentReadbackPosition},
                        endpoint: device.endpoints[0],
                    } as Fz.Message<"closuresWindowCovering", undefined, "readResponse">,
                    null,
                    {invert_cover},
                    {} as Fz.Meta,
                );

                expect(adjacentReadbackPayload).toStrictEqual(expectedPayload);
            },
        );

        it.each([
            {invert_cover: false, terminalTargetPosition: 100, adjacentTargetPosition: 99, expectedTargetPosition: 100},
            {invert_cover: false, terminalTargetPosition: 100, adjacentTargetPosition: 98, expectedTargetPosition: 100},
            {invert_cover: false, terminalTargetPosition: 0, adjacentTargetPosition: 1, expectedTargetPosition: 0},
            {invert_cover: false, terminalTargetPosition: 0, adjacentTargetPosition: 2, expectedTargetPosition: 0},
            {invert_cover: true, terminalTargetPosition: 0, adjacentTargetPosition: 1, expectedTargetPosition: 100},
            {invert_cover: true, terminalTargetPosition: 0, adjacentTargetPosition: 2, expectedTargetPosition: 100},
            {invert_cover: true, terminalTargetPosition: 100, adjacentTargetPosition: 99, expectedTargetPosition: 0},
            {invert_cover: true, terminalTargetPosition: 100, adjacentTargetPosition: 98, expectedTargetPosition: 0},
        ])(
            "normalizes adjacent target_position while stopped when invert_cover=$invert_cover",
            async ({invert_cover, terminalTargetPosition, adjacentTargetPosition, expectedTargetPosition}) => {
                const {msg} = createCurtainMessage();

                await numericAttributes2Payload(msg, {} as Fz.Meta, znclbl01lmDefinition, {invert_cover}, {1057: 2});

                await numericAttributes2Payload(msg, {} as Fz.Meta, znclbl01lmDefinition, {invert_cover}, {1055: terminalTargetPosition});

                const adjacentTargetPayload = await numericAttributes2Payload(
                    msg,
                    {} as Fz.Meta,
                    znclbl01lmDefinition,
                    {invert_cover},
                    {1055: adjacentTargetPosition},
                );

                expect(adjacentTargetPayload).toStrictEqual({target_position: expectedTargetPosition});
            },
        );

        it.each([
            {
                invert_cover: false,
                terminalTargetPosition: 100,
                runningStateValue: 1,
                adjacentPosition: 98,
                expectedPayload: {position: 100, state: "OPEN"},
            },
            {
                invert_cover: false,
                terminalTargetPosition: 0,
                runningStateValue: 0,
                adjacentPosition: 2,
                expectedPayload: {position: 0, state: "CLOSE"},
            },
            {
                invert_cover: true,
                terminalTargetPosition: 0,
                runningStateValue: 0,
                adjacentPosition: 2,
                expectedPayload: {position: 100, state: "CLOSE"},
            },
            {
                invert_cover: true,
                terminalTargetPosition: 100,
                runningStateValue: 1,
                adjacentPosition: 98,
                expectedPayload: {position: 0, state: "OPEN"},
            },
        ])(
            "keeps terminal target through movement for stopped readback when invert_cover=$invert_cover",
            async ({invert_cover, terminalTargetPosition, runningStateValue, adjacentPosition, expectedPayload}) => {
                const {device, msg} = createCurtainMessage();

                await numericAttributes2Payload(msg, {} as Fz.Meta, znclbl01lmDefinition, {invert_cover}, {1055: terminalTargetPosition});
                await numericAttributes2Payload(msg, {} as Fz.Meta, znclbl01lmDefinition, {invert_cover}, {1057: runningStateValue});
                await numericAttributes2Payload(msg, {} as Fz.Meta, znclbl01lmDefinition, {invert_cover}, {1057: 2});

                const adjacentReadbackPayload = fromZigbee.lumi_curtain_position_tilt.convert(
                    znclbl01lmDefinition,
                    {
                        data: {currentPositionLiftPercentage: adjacentPosition},
                        endpoint: device.endpoints[0],
                    } as Fz.Message<"closuresWindowCovering", undefined, "readResponse">,
                    null,
                    {invert_cover},
                    {} as Fz.Meta,
                );

                expect(adjacentReadbackPayload).toStrictEqual(expectedPayload);
            },
        );

        it.each([
            {invert_cover: false, terminalReadbackPosition: 0, requestedPosition: 1, reportedPosition: 1, expectedState: "OPEN"},
            {invert_cover: false, terminalReadbackPosition: 0, requestedPosition: 2, reportedPosition: 2, expectedState: "OPEN"},
            {invert_cover: false, terminalReadbackPosition: 100, requestedPosition: 98, reportedPosition: 98, expectedState: "OPEN"},
            {invert_cover: false, terminalReadbackPosition: 100, requestedPosition: 99, reportedPosition: 99, expectedState: "OPEN"},
            {invert_cover: false, terminalReadbackPosition: 100, requestedPosition: 1, reportedPosition: 1, expectedState: "OPEN"},
            {invert_cover: false, terminalReadbackPosition: 100, requestedPosition: 2, reportedPosition: 2, expectedState: "OPEN"},
            {invert_cover: true, terminalReadbackPosition: 100, requestedPosition: 1, reportedPosition: 99, expectedState: "CLOSE"},
            {invert_cover: true, terminalReadbackPosition: 100, requestedPosition: 2, reportedPosition: 98, expectedState: "CLOSE"},
            {invert_cover: true, terminalReadbackPosition: 0, requestedPosition: 98, reportedPosition: 2, expectedState: "CLOSE"},
            {invert_cover: true, terminalReadbackPosition: 0, requestedPosition: 99, reportedPosition: 1, expectedState: "CLOSE"},
            {invert_cover: true, terminalReadbackPosition: 0, requestedPosition: 1, reportedPosition: 99, expectedState: "CLOSE"},
            {invert_cover: true, terminalReadbackPosition: 0, requestedPosition: 2, reportedPosition: 98, expectedState: "CLOSE"},
        ])(
            "keeps explicit non-terminal near-end target $requestedPosition when invert_cover=$invert_cover",
            async ({invert_cover, terminalReadbackPosition, requestedPosition, reportedPosition, expectedState}) => {
                const {device, msg} = createCurtainMessage();
                const meta = {
                    device,
                    mapped: znclbl01lmDefinition,
                    options: {invert_cover},
                } as Tz.Meta;

                await numericAttributes2Payload(msg, {} as Fz.Meta, znclbl01lmDefinition, {invert_cover}, {1057: 2});

                fromZigbee.lumi_curtain_position_tilt.convert(
                    znclbl01lmDefinition,
                    {
                        data: {currentPositionLiftPercentage: terminalReadbackPosition},
                        endpoint: device.endpoints[0],
                    } as Fz.Message<"closuresWindowCovering", undefined, "readResponse">,
                    null,
                    {invert_cover},
                    {} as Fz.Meta,
                );

                await toZigbee.lumi_curtain_position_state.convertSet(device.endpoints[0], "position", requestedPosition, meta);

                const targetPayload = await numericAttributes2Payload(
                    msg,
                    {} as Fz.Meta,
                    znclbl01lmDefinition,
                    {invert_cover},
                    {1055: reportedPosition},
                );

                const readbackPayload = fromZigbee.lumi_curtain_position_tilt.convert(
                    znclbl01lmDefinition,
                    {
                        data: {currentPositionLiftPercentage: reportedPosition},
                        endpoint: device.endpoints[0],
                    } as Fz.Message<"closuresWindowCovering", undefined, "readResponse">,
                    null,
                    {invert_cover},
                    {} as Fz.Meta,
                );

                expect(targetPayload).toStrictEqual({target_position: requestedPosition});
                expect(readbackPayload).toStrictEqual({position: requestedPosition, state: expectedState});
            },
        );

        it.each([
            {invert_cover: false, runningStateValue: 1, resumedAttr107Position: 99, expectedPosition: 99, expectedState: "OPEN"},
            {invert_cover: true, runningStateValue: 0, resumedAttr107Position: 1, expectedPosition: 99, expectedState: "CLOSE"},
        ])(
            "uses attr 107 again after a later resume when invert_cover=$invert_cover",
            async ({invert_cover, runningStateValue, resumedAttr107Position, expectedPosition, expectedState}) => {
                const {msg} = createCurtainMessage();

                await numericAttributes2Payload(msg, {} as Fz.Meta, znclbl01lmDefinition, {invert_cover}, {1057: 2});

                await numericAttributes2Payload(msg, {} as Fz.Meta, znclbl01lmDefinition, {invert_cover}, {1057: runningStateValue});

                const resumedPayload = await numericAttributes2Payload(
                    msg,
                    {} as Fz.Meta,
                    znclbl01lmDefinition,
                    {invert_cover},
                    {107: resumedAttr107Position},
                );

                expect(resumedPayload).toStrictEqual({position: expectedPosition, state: expectedState});
            },
        );
    });

    describe("trv", () => {
        const factoryDefaultScheduleData = "043e01e0000009600438000006a405640000089881e000000898";
        const factoryDefaultSchedule: TrvScheduleConfig = {
            days: ["mon", "tue", "wed", "thu", "fri"],
            events: [
                {time: 480, temperature: 24},
                {time: 1080, temperature: 17},
                {time: 1380, temperature: 22},
                {time: 480, temperature: 22},
            ],
        };

        describe(trv.decodePreset, () => {
            it("decodes setup mode", () => {
                const preset = trv.decodePreset(3);

                expect(preset).toEqual({
                    setup: true,
                    preset: undefined,
                });
            });

            it("decodes user preset", () => {
                const preset = trv.decodePreset(0);

                expect(preset).toEqual({
                    setup: false,
                    preset: "manual",
                });
            });
        });

        describe(trv.decodeHeartbeat, () => {
            // Samples copied from the debug logs, e.g., Received Zigbee message from 'Thermostat1', type 'attributeReport', cluster 'manuSpecificLumi', data '{"247":{"data":[3,40,28,...
            const heartbeatSetup = Buffer.from([
                3, 40, 28, 5, 33, 3, 0, 10, 33, 18, 126, 13, 35, 25, 9, 0, 0, 17, 35, 1, 0, 0, 0, 101, 32, 3, 102, 41, 156, 9, 103, 41, 96, 9, 104,
                35, 0, 0, 0, 0, 105, 32, 100, 106, 32, 0,
            ]);
            const heartbeatNormalOperation = Buffer.from([
                3, 40, 23, 5, 33, 4, 0, 10, 33, 7, 15, 13, 35, 25, 8, 0, 0, 17, 35, 1, 0, 0, 0, 101, 32, 0, 102, 41, 118, 7, 103, 41, 108, 7, 104, 35,
                0, 0, 0, 0, 105, 32, 99, 106, 32, 0,
            ]);
            const heartbeatValveAlarm = Buffer.from([
                3, 40, 22, 5, 33, 4, 0, 10, 33, 7, 15, 13, 35, 25, 8, 0, 0, 17, 35, 1, 0, 0, 0, 101, 32, 0, 102, 41, 98, 7, 103, 41, 244, 1, 104, 35,
                1, 0, 0, 0, 105, 32, 96, 106, 32, 0,
            ]);

            it("decodes heartbeat in setup mode", () => {
                const heartbeat = trv.decodeHeartbeat(
                    // @ts-expect-error mock
                    {},
                    {},
                    heartbeatSetup,
                );

                expect(heartbeat).toEqual({
                    device_temperature: 28,
                    power_outage_count: 2,
                    firmware_version: "0.0.0_0925",
                    setup: true,
                    preset: undefined,
                    local_temperature: 24.6,
                    internal_heating_setpoint: 24,
                    valve_alarm: false,
                    battery: 100,
                });
            });

            it("decodes heartbeat in normal operation", () => {
                const heartbeat = trv.decodeHeartbeat(
                    // @ts-expect-error mock
                    {},
                    {},
                    heartbeatNormalOperation,
                );

                expect(heartbeat).toEqual({
                    device_temperature: 23,
                    power_outage_count: 3,
                    firmware_version: "0.0.0_0825",
                    setup: false,
                    preset: "manual",
                    local_temperature: 19.1,
                    internal_heating_setpoint: 19,
                    valve_alarm: false,
                    battery: 99,
                });
            });

            it("decodes valve alarm", () => {
                const heartbeat = trv.decodeHeartbeat(
                    // @ts-expect-error mock
                    {},
                    {},
                    heartbeatValveAlarm,
                );

                expect(heartbeat).toEqual(
                    expect.objectContaining({
                        valve_alarm: true,
                    }),
                );
            });
        });

        describe(trv.decodeSchedule, () => {
            it("reads schedule object from buffer", () => {
                const data = Buffer.from(factoryDefaultScheduleData, "hex");

                const schedule = trv.decodeSchedule(data);

                expect(schedule).toEqual(factoryDefaultSchedule);
            });
        });

        describe(trv.validateSchedule, () => {
            it("fails on empty events", () => {
                expect(() =>
                    trv.validateSchedule({
                        days: ["mon"],
                        events: [],
                    }),
                ).toThrowError(/must contain an array of 4/);
            });

            it("fails on insufficient number of events", () => {
                expect(() =>
                    trv.validateSchedule({
                        days: ["mon"],
                        events: [{time: 0, temperature: 0}],
                    }),
                ).toThrowError(/must contain an array of 4/);
            });

            it("fails on invalid event time type", () => {
                expect(() =>
                    trv.validateSchedule({
                        days: ["mon"],
                        events: [
                            {time: -1, temperature: 0},
                            {time: 0, temperature: 10},
                            {time: 0, temperature: 10},
                            {time: 0, temperature: 10},
                        ],
                    }),
                ).toThrowError(/Time must be a positive integer number/);
            });

            it("fails on invalid event temperature value", () => {
                expect(() =>
                    trv.validateSchedule({
                        days: ["mon"],
                        events: [
                            {time: 0, temperature: 4},
                            {time: 0, temperature: 10},
                            {time: 0, temperature: 10},
                            {time: 0, temperature: 10},
                        ],
                    }),
                ).toThrowError(/temperature must be between/);
            });

            it("fails on invalid event temperature value", () => {
                expect(() =>
                    trv.validateSchedule({
                        days: ["mon"],
                        events: [
                            {time: 0, temperature: 30.1},
                            {time: 0, temperature: 10},
                            {time: 0, temperature: 10},
                            {time: 0, temperature: 10},
                        ],
                    }),
                ).toThrowError(/temperature must be between/);
            });

            it("fails if any individual duration is less than 1 hour", () => {
                expect(() =>
                    trv.validateSchedule({
                        days: ["mon"],
                        events: [
                            {time: 0, temperature: 5},
                            {time: 59, temperature: 5},
                            {time: 5 * 60, temperature: 5},
                            {time: 23 * 60, temperature: 5},
                        ],
                    }),
                ).toThrowError(/at least 1 hour apart/);
            });

            it("fails if minimum total duration is more than 24 hours", () => {
                expect(() =>
                    trv.validateSchedule({
                        days: ["mon"],
                        events: [
                            {time: 8, temperature: 5},
                            {time: 10 * 60, temperature: 5},
                            {time: 23 * 60, temperature: 5},
                            {time: 9 * 60, temperature: 5},
                        ],
                    }),
                ).toThrowError(/at most 24 hours apart/);
            });
        });

        describe(trv.encodeSchedule, () => {
            it("converts schedule object to buffer", () => {
                const buffer = trv.encodeSchedule(factoryDefaultSchedule);

                expect(buffer).toEqual(Buffer.from(factoryDefaultScheduleData, "hex"));
            });
        });

        describe(trv.stringifySchedule, () => {
            it("converts schedule object to human-readable string pattern", () => {
                const schedule = trv.stringifySchedule(factoryDefaultSchedule);

                expect(schedule).toEqual("mon,tue,wed,thu,fri|8:00,24.0|18:00,17.0|23:00,22.0|8:00,22.0");
            });
        });

        describe(trv.parseSchedule, () => {
            it("converts human-readable string pattern to schedule object", () => {
                const schedule = trv.parseSchedule("mon,tue,wed,thu,fri|8:00,24.0|18:00,17.0|23:00,22.0|8:00,22.0");

                expect(schedule).toEqual(factoryDefaultSchedule);
            });

            it("converts undefined value to empty schedule object", () => {
                const schedule = trv.parseSchedule(undefined);

                expect(schedule).toEqual({days: [], events: []});
            });

            it("converts empty string to empty schedule object", () => {
                const schedule = trv.parseSchedule("");

                expect(schedule).toEqual({days: [], events: []});
            });

            it("handles invalid time pattern", () => {
                expect(() => trv.parseSchedule("mon,tue,wed,thu,fri|8-00,24.0|18:00,17.0|23:00,22.0|8:00,22.0")).toThrowError(/Invalid time format/);
            });
        });

        describe("Feeder schedule", () => {
            it("Schedule 0 days", () => {
                const data = Buffer.from([0, 5, 43, 8, 0, 8, 200, 2, 47, 47]);
                const result = fromZigbee.lumi_feeder.convert(
                    null,
                    // @ts-expect-error mock
                    {data: {65521: data}},
                    null,
                    null,
                    null,
                );
                expect(result).toStrictEqual({schedule: []});
            });

            it("Schedule 1 day", () => {
                const data = Buffer.from([0, 5, 9, 8, 0, 8, 200, 10, 55, 70, 48, 49, 48, 49, 48, 49, 48, 48]);
                const result = fromZigbee.lumi_feeder.convert(
                    null,
                    // @ts-expect-error mock
                    {data: {65521: data}},
                    null,
                    null,
                    null,
                );
                expect(result).toStrictEqual({schedule: [{days: "everyday", hour: 1, minute: 1, size: 1}]});
            });
            it("Too small frame", () => {
                const data = Buffer.from([128, 2, 2, 48]);
                const result = fromZigbee.lumi_feeder.convert(
                    null,
                    // @ts-expect-error mock
                    {data: {65521: data}},
                    null,
                    null,
                    null,
                );
                expect(result).toStrictEqual({});
            });
        });
    });

    describe("UT-A01E NTC sensor", () => {
        const extend = lumiModernExtend.w500NtcSensor();
        const options = {manufacturerCode: 0x115f};
        const fromDevice = (data: KeyValueAny, state: KeyValueAny = {}) =>
            extend.fromZigbee[0].convert(
                {model: "UT-A01E"} as Definition,
                // @ts-expect-error mock
                {data},
                null,
                {},
                {state} as Fz.Meta,
            );
        const set = async (key: string, value: unknown, state: KeyValueAny = {}, message: KeyValueAny = {[key]: value}) => {
            const endpoint = mockDevice({modelID: "lumi.airrtc.aeu001", endpoints: [{ID: 1}]}).getEndpoint(1);
            const converter = extend.toZigbee.find((c) => c.key.includes(key));
            const result = await converter.convertSet(endpoint, key, value, {state, message} as Tz.Meta);
            return {endpoint, result};
        };

        it("encodes the beta in the 2 least significant bytes of a float32 close to the beta", () => {
            for (const beta of [1000, 3430, 3950, 4096, 8192, 9999]) {
                const encoded = w500Ntc.encodeBeta(beta);
                const buffer = Buffer.alloc(4);
                buffer.writeFloatBE(encoded, 0);
                expect(buffer.readFloatBE(0)).toStrictEqual(encoded);
                expect(buffer.readUInt16BE(2)).toStrictEqual(beta);
                expect(Number.isInteger(encoded)).toStrictEqual(false);
                expect(w500Ntc.decodeBeta(encoded)).toStrictEqual(beta);
            }
            expect(w500Ntc.encodeBeta(3430)).toStrictEqual(3424.83740234375);
            expect(Math.abs(w500Ntc.encodeBeta(3950) - 3950)).toBeLessThan(8);
        });

        it("decodes the values reported before and after a power cycle", () => {
            expect(fromDevice({789: 2, 790: 3424.83740234375})).toStrictEqual({ntc_r25: 2, ntc_beta: 3430, ntc_sensor_type: "custom"});
            expect(fromDevice({789: 2000, 790: 3430})).toStrictEqual({ntc_r25: 2, ntc_beta: 3430, ntc_sensor_type: "custom"});
            expect(fromDevice({789: 10000, 790: 3950})).toStrictEqual({ntc_r25: 10, ntc_beta: 3950, ntc_sensor_type: "ntc_10k"});
            expect(fromDevice({789: 50})).toStrictEqual({ntc_r25: 50, ntc_sensor_type: "ntc_50k"});
            expect(fromDevice({789: 10}, {ntc_beta: 3435})).toStrictEqual({ntc_r25: 10, ntc_sensor_type: "custom"});
            expect(fromDevice({790: 3950}, {ntc_r25: 100})).toStrictEqual({ntc_beta: 3950, ntc_sensor_type: "ntc_100k"});
            expect(fromDevice({640: 2})).toBeUndefined();
        });

        it("writes the resistance and beta of a preset", async () => {
            const {endpoint, result} = await set("ntc_sensor_type", "ntc_50k");
            expect(endpoint.write).toHaveBeenCalledWith("manuSpecificLumi", {789: {value: 50, type: 0x23}}, options);
            expect(endpoint.write).toHaveBeenCalledWith("manuSpecificLumi", {790: {value: w500Ntc.encodeBeta(3950), type: 0x39}}, options);
            expect(result).toStrictEqual({state: {ntc_sensor_type: "ntc_50k", ntc_r25: 50, ntc_beta: 3950}});
        });

        it("writes a custom sensor", async () => {
            const r25 = await set("ntc_r25", 2, {ntc_beta: 3950});
            expect(r25.endpoint.write).toHaveBeenCalledWith("manuSpecificLumi", {789: {value: 2, type: 0x23}}, options);
            expect(r25.result).toStrictEqual({state: {ntc_r25: 2, ntc_sensor_type: "custom"}});

            const beta = await set("ntc_beta", 3430, {ntc_r25: 2});
            expect(beta.endpoint.write).toHaveBeenCalledWith("manuSpecificLumi", {790: {value: 3424.83740234375, type: 0x39}}, options);
            expect(beta.result).toStrictEqual({state: {ntc_beta: 3430, ntc_sensor_type: "custom"}});

            const custom = await set("ntc_sensor_type", "custom", {ntc_r25: 10}, {ntc_sensor_type: "custom", ntc_r25: 2, ntc_beta: 3430});
            expect(custom.endpoint.write).toHaveBeenCalledWith("manuSpecificLumi", {789: {value: 2, type: 0x23}}, options);
            expect(custom.endpoint.write).toHaveBeenCalledWith("manuSpecificLumi", {790: {value: 3424.83740234375, type: 0x39}}, options);
            expect(custom.result).toStrictEqual({state: {ntc_sensor_type: "custom", ntc_r25: 2, ntc_beta: 3430}});
        });

        it("rejects invalid values", async () => {
            await expect(set("ntc_r25", 2.2)).rejects.toThrow("ntc_r25 must be a whole number between 1 and 999");
            await expect(set("ntc_r25", 1000)).rejects.toThrow("ntc_r25 must be a whole number between 1 and 999");
            await expect(set("ntc_beta", 500)).rejects.toThrow("ntc_beta must be a whole number between 1000 and 9999");
            await expect(set("ntc_sensor_type", "unknown")).rejects.toThrow("ntc_sensor_type must be one of");
            await expect(set("ntc_sensor_type", "custom")).rejects.toThrow("Set 'ntc_r25' and 'ntc_beta' to use a custom NTC sensor");
        });

        it("is used by the W500", async () => {
            const definition = await findByDevice(mockDevice({modelID: "lumi.airrtc.aeu001", endpoints: [{ID: 1}]}));
            const properties = definition.exposes.map((e) => (typeof e === "function" ? undefined : e.property));
            expect(properties).toEqual(expect.arrayContaining(["ntc_sensor_type", "ntc_r25", "ntc_beta"]));
        });
    });

    describe("WXKG01LM hold length", () => {
        const definition = {model: "WXKG01LM"} as Definition;

        const message = (onOff: number, sequence: number, device: ReturnType<typeof mockDevice>) =>
            ({
                device,
                endpoint: device.endpoints[0],
                data: {onOff},
                meta: {zclTransactionSequenceNumber: sequence},
            }) as unknown as Fz.Message<"genOnOff", undefined, "attributeReport">;

        beforeEach(() => {
            vi.useFakeTimers();
            vi.setSystemTime(new Date("2026-08-22T00:00:00Z"));
        });

        afterEach(() => {
            vi.useRealTimers();
        });

        it("reports the hold length under action_duration, which is not part of the device state", () => {
            const device = mockDevice({modelID: "lumi.sensor_switch", endpoints: [{ID: 1}]}, "EndDevice");
            const published: KeyValueAny[] = [];

            fromZigbee.lumi_action_WXKG01LM.convert(definition, message(0, 1, device), (payload) => published.push(payload), {}, null);
            // The converter calls a press a hold once 1000 ms pass without a release.
            vi.advanceTimersByTime(1000);
            vi.advanceTimersByTime(1500);
            fromZigbee.lumi_action_WXKG01LM.convert(definition, message(1, 2, device), (payload) => published.push(payload), {}, null);

            expect(published).toStrictEqual([{action: "hold"}, {action: "release", action_duration: 1500}]);
        });

        it("leaves a short press without a duration at all", () => {
            const device = mockDevice({modelID: "lumi.sensor_switch", endpoints: [{ID: 1}], ieeeAddr: "0x87654321"}, "EndDevice");
            const published: KeyValueAny[] = [];

            fromZigbee.lumi_action_WXKG01LM.convert(definition, message(0, 3, device), (payload) => published.push(payload), {}, null);
            vi.advanceTimersByTime(200);
            fromZigbee.lumi_action_WXKG01LM.convert(definition, message(1, 4, device), (payload) => published.push(payload), {}, null);

            expect(published).toStrictEqual([{action: "single"}]);
        });
    });
});

describe("SJCGQ12LM IAS enrollment", () => {
    const coordinatorIeeeAddr = "0x00124b002a2ebcfd";
    const notEnrolled = {zoneState: 0, iasCieAddr: "0x0000000000000000"};
    const enrolled = {zoneState: 1, iasCieAddr: coordinatorIeeeAddr};

    const setup = async (read: ReturnType<typeof vi.fn<() => Promise<Record<string, unknown>>>>) => {
        const device = mockDevice(
            {
                modelID: "lumi.flood.agl02",
                manufacturerName: "LUMI",
                endpoints: [{ID: 1, inputClusters: ["genBasic", "ssIasZone", "genIdentify", "genPowerCfg"], read}],
            },
            "EndDevice",
        );
        const coordinatorEndpoint = mockDevice({modelID: "coordinator", endpoints: [{ID: 1}], ieeeAddr: coordinatorIeeeAddr}).getEndpoint(1);

        return {device, endpoint: device.getEndpoint(1), coordinatorEndpoint, definition: await findByDevice(device)};
    };

    it("enrolls the device when it reports zoneState 0", async () => {
        const read = vi.fn().mockResolvedValueOnce(notEnrolled).mockResolvedValueOnce(enrolled);
        const {device, endpoint, coordinatorEndpoint, definition} = await setup(read);

        await definition.configure?.(device, coordinatorEndpoint, definition);

        expect(endpoint.write).toHaveBeenCalledWith("ssIasZone", {iasCieAddr: coordinatorIeeeAddr}, {sendPolicy: "immediate"});
        expect(endpoint.command).toHaveBeenCalledWith(
            "ssIasZone",
            "enrollRsp",
            {enrollrspcode: 0, zoneid: 23},
            {disableDefaultResponse: true, sendPolicy: "immediate"},
        );
    });

    it("leaves an already enrolled device alone", async () => {
        const read = vi.fn().mockResolvedValue(enrolled);
        const {device, endpoint, coordinatorEndpoint, definition} = await setup(read);

        await definition.configure?.(device, coordinatorEndpoint, definition);

        expect(endpoint.write).not.toHaveBeenCalled();
        expect(endpoint.command).not.toHaveBeenCalled();
    });

    it("fails when the device stays unenrolled", async () => {
        const read = vi.fn().mockResolvedValue(notEnrolled);
        const {device, coordinatorEndpoint, definition} = await setup(read);

        await expect(definition.configure?.(device, coordinatorEndpoint, definition)).rejects.toThrow("IAS enrollment failed");
    });
});

describe("TH-S04D (W100) thermostat", () => {
    afterEach(() => globalStore.clear());

    const setup = (meta: KeyValueAny = {}, options: KeyValueAny = {}, extraState: KeyValueAny = {}) => {
        const device = mockDevice(
            {
                modelID: "lumi.sensor_ht.agl001",
                ieeeAddr: "0x54ef4410013afed0",
                endpoints: [{ID: 1, inputClusters: ["msTemperatureMeasurement", "msRelativeHumidity", 0xfcc0]}],
            },
            "EndDevice",
        );
        device.meta = meta;
        vi.spyOn(device, "save").mockImplementation(() => {});
        const endpoint = device.getEndpoint(1);
        const write = vi.fn();
        endpoint.write = write;
        const state: KeyValueAny = {
            thermostat_mode: "ON",
            system_mode: "heat",
            occupied_heating_setpoint: 20,
            fan_mode: "auto",
            unused: "0",
            ...extraState,
        };
        const tzMeta = {device, state, options} as unknown as Tz.Meta;
        const set = async (converter: "w100_pmtsd" | "w100_mode", key: string, value: unknown) =>
            await toZigbee[converter].convertSet(endpoint, key, value, tzMeta);
        const deviceExposesChanged = vi.fn();
        const report = async (data: KeyValueAny) =>
            await fromZigbee.w100_specific.convert(
                undefined,
                // @ts-expect-error mock
                {type: "attributeReport", data, endpoint, device},
                undefined,
                options,
                {device, state, deviceExposesChanged},
            );
        return {device, endpoint, write, set, report, state, deviceExposesChanged};
    };
    const tlvWrites = (write: ReturnType<typeof vi.fn>) => write.mock.calls.filter((c) => c[1][372]).map((c) => c[1][372].value.toString("hex"));
    const definition = async (device: Zh.Device) => await findByDevice(device);
    const frames = (write: ReturnType<typeof vi.fn>): Buffer[] => write.mock.calls.map((c) => c[1][65522].value);
    const expectValid = (frame: Buffer) => {
        expect(frame.subarray(0, 6).reduce((sum, b) => sum + b, 0) & 0xff).toStrictEqual(0);
        expect(frame[2]).toStrictEqual(frame.length - 6);
        expect(frame[8]).toStrictEqual(frame.length - 9);
    };

    it("PMTSD: sends valid frames building on the last sent values", async () => {
        const {write, set} = setup();
        await set("w100_pmtsd", "system_mode", "cool");
        expect(await set("w100_pmtsd", "occupied_heating_setpoint", 8.6)).toStrictEqual({
            state: {system_mode: "cool", occupied_heating_setpoint: 9, fan_mode: "auto", unused: "0"},
        });
        for (const frame of frames(write)) expectValid(frame);
        expect(frames(write).map((f) => f.subarray(22).toString())).toStrictEqual(["P0_M0_T20_S0_D0", "P0_M0_T9_S0_D0"]);
        expect(frames(write)[1][4]).toStrictEqual(frames(write)[0][4] + 1);
        await expect(set("w100_pmtsd", "occupied_heating_setpoint", 31)).rejects.toThrow("must be between 5 and 30");
    });

    it("PMTSD: keeps the frame counter in the device meta, skipping ahead after a restart", async () => {
        const {write, set, device} = setup({w100Counter: 250});
        await set("w100_pmtsd", "occupied_heating_setpoint", 21);
        await set("w100_pmtsd", "occupied_heating_setpoint", 22);
        expect(frames(write).map((f) => f[4])).toStrictEqual([5, 6]);
        expect(device.meta.w100Counter).toStrictEqual(6);
    });

    it("PMTSD: acknowledges a change on the device and sends back the result", async () => {
        const {write, report} = setup();
        const data = Buffer.from("M0_T22");
        const result = await report({65522: Buffer.from([0xaa, 0x71, 0, 0x84, 0x12, 0, 5, 0x41, 0, 0x08, 0x00, 0x08, 0x44, data.length, ...data])});
        expect(result).toMatchObject({system_mode: "cool", occupied_heating_setpoint: 22, MW: "0", TW: "22"});
        const [ack, state] = frames(write);
        expectValid(ack);
        expect([ack[3], ack[4]]).toStrictEqual([0x24, 0x12]);
        expect(state.subarray(22).toString()).toStrictEqual("P0_M0_T22_S0_D0");
    });

    it("PMTSD: responds to a request", async () => {
        const {write, report} = setup();
        const result = await report({65522: Buffer.from([0xaa, 0x71, 0, 0x84, 0x12, 0, 5, 0x41, 0, 0x08, 0x00, 0x08, 0x44])});
        expect(result).toMatchObject({action: "W100_PMTSD_request"});
        expect(frames(write)[1].subarray(22).toString()).toStrictEqual("P0_M1_T20_S0_D0");
    });

    it("external sensor: sends the last value when the W100 requests it", async () => {
        // Frame captured from a W100 (firmware 1643), kind 1 = temperature, 2 = humidity.
        const request = (kind: number) => ({
            65522: Buffer.from(`aa710f84163c06410f00158d00019d1b98000${kind}0055`, "hex"),
        });
        const {write, report, state} = setup({}, {}, {sensor: "external", external_humidity: 89});
        await report(request(2));
        const [ack, value] = frames(write);
        expect([ack[3], ack[4]]).toStrictEqual([0x24, 0x16]);
        expectValid(value);
        expect(value.subarray(6).toString("hex")).toStrictEqual("05411000158d00019d1b9800020055460b1000");

        // No value known yet, or internal sensor: only the acknowledgement.
        write.mockClear();
        await report(request(1));
        state.sensor = "internal";
        await report(request(2));
        expect(frames(write).map((f) => f[3])).toStrictEqual([0x24, 0x24]);
    });

    it("0x0174: decodes the thermostat state", async () => {
        const {report} = setup({w100HaMode: "ON"});
        expect(await report({372: Buffer.from("01300302295a0a033005", "hex")})).toStrictEqual({
            system_mode: "cool",
            occupied_heating_setpoint: 26.5,
            fan_mode: "auto",
        });
        // Auto mode is reported without setpoint, limits are echoed
        expect(await report({372: Buffer.from("0130010429f401033001", "hex")})).toStrictEqual({system_mode: "auto", fan_mode: "low"});
    });

    it("0x0174: only writes the changed value", async () => {
        const {write, set} = setup({w100HaMode: "ON"});
        expect(await set("w100_pmtsd", "occupied_heating_setpoint", 26.5)).toStrictEqual({state: {occupied_heating_setpoint: 26.5}});
        await set("w100_pmtsd", "system_mode", "off");
        expect(write.mock.calls.map((c) => c[1][372].value.toString("hex"))).toStrictEqual(["02295a0a", "013000"]);
    });

    it("thermostat_mode: subscribes based on the firmware and after a reboot", async () => {
        const {device, endpoint, write, set, report} = setup();
        endpoint.read = vi.fn().mockRejectedValueOnce(new Error("Status 'UNSUPPORTED_ATTRIBUTE'")).mockResolvedValue({373: 50});

        await set("w100_mode", "thermostat_mode", "ON");
        expect(device.meta.w100HaMode).toBeUndefined();
        expectValid(frames(write)[0]);
        await report({238: 1641});
        expect(write).toHaveBeenCalledTimes(1);

        // Setpoint step, then the state, the limits (tags 4-7) and the allowed modes / fan modes (tags 8/9, all allowed).
        const subscribe = [
            {373: {value: 50, type: 33}},
            {372: {value: Buffer.from("0130040229d0070330050429f4010529b80b0629f4010729b80b08181b09182e", "hex"), type: 65}},
        ];
        write.mockClear();
        await set("w100_mode", "thermostat_mode", "ON");
        expect(device.meta.w100HaMode).toStrictEqual("ON");
        // The PMTSD subscription is cleared once (PMTSD thermostat mode OFF frame, action 0x04) before the first subscription.
        expect(write.mock.calls[0][1][65522].value[6]).toStrictEqual(0x04);
        expect(write.mock.calls.slice(1).map((c) => c[1])).toStrictEqual(subscribe);

        write.mockClear();
        globalStore.clear(); // The restore runs at most every 10 seconds.
        await report({238: 1643});
        expect(write.mock.calls.map((c) => c[1])).toStrictEqual(subscribe);

        write.mockClear();
        await set("w100_mode", "thermostat_mode", "OFF");
        expect(device.meta.w100HaMode).toStrictEqual("OFF");
        expectValid(write.mock.calls[0][1][65522].value);
        expect(write.mock.calls[1][1][372].value.toString("hex")).toStrictEqual("001000");
    });
    it("exposes follow the protocol and the options", async () => {
        const {device} = setup();
        const exposes = (await definition(device)).exposes as DefinitionExposesFunction;
        // biome-ignore lint/suspicious/noExplicitAny: test
        const climate = (options: KeyValueAny) => exposes(device, options).find((e) => e.type === "climate") as any;
        const feature = (options: KeyValueAny, name: string) => climate(options).features.find((f: Expose) => f.name === name);

        // PMTSD: whole degrees and the PMTSD data.
        expect(feature({min_target_temp: 12, max_target_temp: 26}, "occupied_heating_setpoint")).toMatchObject({
            value_min: 12,
            value_max: 26,
            value_step: 1,
        });
        expect(exposes(device, {}).find((e) => e.name === "PMTSD_from_W100_Data")).toBeDefined();
        device.meta.w100HaMode = "ON";
        expect(feature({setpoint_step: 0.1}, "occupied_heating_setpoint").value_step).toStrictEqual(0.1);
        expect(exposes(device, {}).find((e) => e.name === "PMTSD_from_W100_Data")).toBeUndefined();
        expect(feature({system_modes: ["heat", "off"]}, "system_mode").values).toStrictEqual(["off", "heat"]);
        expect(feature({fan_modes: ["high", "auto"]}, "fan_mode").values).toStrictEqual(["auto", "high"]);
        expect(feature({fan_modes: ["none"]}, "fan_mode")).toBeUndefined();
        expect(feature({thermostat_protocol: "legacy"}, "occupied_heating_setpoint").value_step).toStrictEqual(1);
    });

    it("0x0174: sends the step, the allowed modes and fan modes, refuses the others", async () => {
        const options = {setpoint_step: 0.1, system_modes: ["off", "heat"], fan_modes: ["none"]};
        const {write, set} = setup({w100HaMode: "OFF", w100PmtsdCleared: true}, options);
        await set("w100_mode", "thermostat_mode", "ON");
        expect(write.mock.calls[0][1]).toStrictEqual({373: {value: 10, type: 33}});
        // Tag 8: off (bit 0) + heat (bit 4) = 0x11, tag 9: no fan = 0x00.
        expect(tlvWrites(write)[0].endsWith("081811091800")).toStrictEqual(true);
        expect(await set("w100_pmtsd", "occupied_heating_setpoint", 20.36)).toStrictEqual({state: {occupied_heating_setpoint: 20.4}});
        await expect(set("w100_pmtsd", "system_mode", "cool")).rejects.toThrow("not allowed");
        await expect(set("w100_pmtsd", "fan_mode", "high")).rejects.toThrow("not allowed");
    });

    it("0x0174: reverts a mode and a fan mode not allowed, detects the protocol and clears the stale keys", async () => {
        const pmtsdData = "PMTSD_from_W100_Data";
        const {device, write, report, deviceExposesChanged} = setup(
            {},
            {system_modes: ["off", "heat"], fan_modes: ["low", "auto"]},
            {PW: "0", [pmtsdData]: "x"},
        );
        expect(await report({372: Buffer.from("01300302295a0a033003", "hex")})).toStrictEqual({
            system_mode: "heat",
            fan_mode: "auto",
            PW: null,
            [pmtsdData]: null,
        });
        expect(tlvWrites(write)).toStrictEqual(["013004033005"]);
        expect(device.meta.w100HaMode).toStrictEqual("ON");
        expect(deviceExposesChanged).toHaveBeenCalled();
    });

    it("PMTSD: reverts a mode and a fan mode not allowed", async () => {
        const {write, report} = setup({}, {system_modes: ["off", "heat"], fan_modes: ["auto", "high"]});
        const data = Buffer.from("M0_S2");
        const result = await report({65522: Buffer.from([0xaa, 0x71, 0, 0x84, 0x12, 0, 5, 0x41, 0, 0x08, 0x00, 0x08, 0x44, data.length, ...data])});
        expect(result).toMatchObject({system_mode: "heat", fan_mode: "auto"});
        expect(frames(write)[1].subarray(22).toString()).toStrictEqual("P0_M1_T20_S0_D0");
    });

    it("thermostat_protocol: forces the protocol without detection", async () => {
        const {endpoint, write, set} = setup({}, {thermostat_protocol: "legacy"});
        endpoint.read = vi.fn();
        await set("w100_mode", "thermostat_mode", "ON");
        expect(endpoint.read).not.toHaveBeenCalled();
        expect(frames(write)[0][6]).toStrictEqual(0x02);
    });

    it("0x00F7: records the reception and clears the bogus state", async () => {
        const {device, report} = setup({}, {}, {state: "OFF"});
        expect(await report({247: Buffer.from([0x66, 0x20, 0x64])})).toStrictEqual({state: null});
        expect(globalStore.getValue(device, "w100_struct_received")).toBeGreaterThan(Date.now() - 1000);
    });

    it("restore: rebinds, configures reporting and subscribes with the mode set by the user", async () => {
        const {endpoint, write, report} = setup({w100HaMode: "ON", w100ThermostatMode: "ON", w100PmtsdCleared: true}, {}, {thermostat_mode: "OFF"});
        const coordinator = {ID: 1} as Zh.Endpoint;
        const temperature = Zcl.Utils.getCluster("msTemperatureMeasurement");
        vi.spyOn(endpoint, "binds", "get").mockReturnValue([{cluster: temperature, target: coordinator}]);
        vi.spyOn(endpoint, "configuredReportings", "get").mockReturnValue([
            {
                cluster: temperature,
                attribute: temperature.attributes.measuredValue,
                minimumReportInterval: 1,
                maximumReportInterval: 3600,
                reportableChange: 1,
            },
        ]);
        endpoint.read = vi.fn();

        await report({238: 4139});
        expect(endpoint.bind).toHaveBeenCalledWith("msTemperatureMeasurement", coordinator);
        expect(endpoint.configureReporting).toHaveBeenCalledWith(
            temperature.ID,
            [{attribute: {ID: 0, type: Zcl.DataType.INT16}, minimumReportInterval: 1, maximumReportInterval: 3600, reportableChange: 1}],
            undefined,
        );
        // Subscribed although a 0x0172 report changed thermostat_mode to OFF, then the mode is read again.
        expect(tlvWrites(write).length).toStrictEqual(1);
        expect(endpoint.read).toHaveBeenCalledWith("manuSpecificLumi", [0x0172], {manufacturerCode: 0x115f});
        // At most once per 10 seconds.
        await report({238: 4139});
        expect(tlvWrites(write).length).toStrictEqual(1);
    });

    it("configure: turns the thermostat mode off only on a new device", async () => {
        const coordinatorEndpoint = mockDevice({modelID: "coordinator", endpoints: [{ID: 1}]}).getEndpoint(1);
        for (const [meta, unsubscribed] of [
            [{}, true],
            [{w100ThermostatMode: "ON"}, false],
        ] as const) {
            const {device, write} = setup({...meta});
            const def = await definition(device);
            await def.configure?.(device, coordinatorEndpoint, def);
            expect(tlvWrites(write).includes("001000")).toStrictEqual(unsubscribed);
            expect(device.getEndpoint(1).bind).toHaveBeenCalledWith("manuSpecificLumi", coordinatorEndpoint);
        }
    });

    it("events: reads the mode after an interview, restores when silent for 2 hours", async () => {
        vi.useFakeTimers();
        try {
            const {device, endpoint} = setup();
            const temperature = Zcl.Utils.getCluster("msTemperatureMeasurement");
            vi.spyOn(endpoint, "binds", "get").mockReturnValue([{cluster: temperature, target: {ID: 1} as Zh.Endpoint}]);
            const def = await definition(device);
            const data = {device, options: {}, state: {}, deviceExposesChanged: vi.fn()};
            await def.onEvent?.({type: "deviceInterview", data: {...data, status: "successful"}});
            expect(endpoint.read).toHaveBeenCalledWith("manuSpecificLumi", [0x0172], {manufacturerCode: 0x115f});

            await def.onEvent?.({type: "start", data});
            await vi.advanceTimersByTimeAsync(90 * 60 * 1000);
            expect(endpoint.bind).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
            expect(endpoint.bind).toHaveBeenCalledWith("msTemperatureMeasurement", {ID: 1});
            await def.onEvent?.({type: "stop", data: {ieeeAddr: device.ieeeAddr}});
        } finally {
            vi.useRealTimers();
        }
    });

    it("external sensor: incrementing counter, latest values sent on wake-up with the battery read", async () => {
        const {device, endpoint, write} = setup();
        const def = await definition(device);
        const tzMeta = {device, state: {sensor: "external"}, options: {}} as unknown as Tz.Meta;
        const converter = def.toZigbee.find((c) => c.key.includes("external_temperature")) as Tz.Converter;
        write.mockRejectedValue(new Error("timeout"));
        for (const value of [20, 21]) await converter.convertSet(endpoint, "external_temperature", value, tzMeta);
        await converter.convertSet(endpoint, "external_humidity", 50, tzMeta);
        write.mockReset();
        endpoint.read = vi.fn();

        for (const c of def.fromZigbee.filter((c) => c.cluster === "msTemperatureMeasurement")) {
            // @ts-expect-error mock
            await c.convert(
                def,
                {type: "attributeReport", data: {measuredValue: 2000}, device, endpoint},
                vi.fn(),
                {},
                {device, state: {sensor: "external"}},
            );
        }
        await vi.waitFor(() => expect(endpoint.read).toHaveBeenCalledWith("manuSpecificLumi", [0x00f7], {manufacturerCode: 0x115f}));
        const sent = frames(write);
        for (const frame of sent) expectValid(frame);
        expect(sent.map((f) => [f[f.length - 7], f.subarray(f.length - 4).readFloatBE()])).toStrictEqual([
            [1, 2100],
            [2, 5000],
        ]);
        expect(sent[1][4]).toStrictEqual((sent[0][4] + 1) & 0xff);
    });
});
