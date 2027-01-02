import {beforeAll, beforeEach, describe, expect, test, vi} from "vitest";
import {Zcl} from "zigbee-herdsman";
import {Group} from "zigbee-herdsman/dist/controller/model";
import * as zhc from "../src";
import * as globalStore from "../src/lib/store";
import type {KeyValue, Tz} from "../src/lib/types";
import {mockDevice} from "./utils";

describe("toZigbee converters", () => {
    describe("light_colortemp_move", () => {
        let device: ReturnType<typeof mockDevice>;
        let mockMeta: Tz.Meta;

        beforeEach(async () => {
            vi.clearAllMocks();

            device = mockDevice({
                modelID: "test_device",
                manufacturerName: "test_manufacturer",
                endpoints: [{ID: 1}],
            });

            const definition = await zhc.findByDevice(device);

            mockMeta = {
                state: {},
                device,
                message: null,
                mapped: definition,
                options: null,
                publish: null,
                endpoint_name: null,
            };
        });

        test("should handle simple positive number input", async () => {
            const converter = zhc.toZigbee.light_colortemp_move;
            await converter.convertSet(device.endpoints[0], "color_temp_move", 30, mockMeta);

            expect(device.endpoints[0].command).toHaveBeenCalledWith(
                "lightingColorCtrl",
                "moveColorTemp",
                {movemode: 1, rate: 30, minimum: 0, maximum: 600, optionsMask: 0, optionsOverride: 0},
                {},
            );
        });

        test("should handle simple negative number input", async () => {
            const converter = zhc.toZigbee.light_colortemp_move;
            await converter.convertSet(device.endpoints[0], "color_temp_move", -40, mockMeta);

            expect(device.endpoints[0].command).toHaveBeenCalledWith(
                "lightingColorCtrl",
                "moveColorTemp",
                {movemode: 3, rate: 40, minimum: 0, maximum: 600, optionsMask: 0, optionsOverride: 0},
                {},
            );
        });

        test("should handle zero to stop movement", async () => {
            const converter = zhc.toZigbee.light_colortemp_move;
            await converter.convertSet(device.endpoints[0], "color_temp_move", 0, mockMeta);

            expect(device.endpoints[0].command).toHaveBeenCalledWith(
                "lightingColorCtrl",
                "moveColorTemp",
                {movemode: 0, rate: 1, minimum: 0, maximum: 600, optionsMask: 0, optionsOverride: 0},
                {},
            );
        });

        test("should handle string stop command", async () => {
            const converter = zhc.toZigbee.light_colortemp_move;
            await converter.convertSet(device.endpoints[0], "color_temp_move", "stop", mockMeta);

            expect(device.endpoints[0].command).toHaveBeenCalledWith(
                "lightingColorCtrl",
                "moveColorTemp",
                {movemode: 0, rate: 1, minimum: 153, maximum: 370, optionsMask: 0, optionsOverride: 0},
                {},
            );
        });

        test("should handle string release command", async () => {
            const converter = zhc.toZigbee.light_colortemp_move;
            await converter.convertSet(device.endpoints[0], "color_temp_move", "release", mockMeta);

            expect(device.endpoints[0].command).toHaveBeenCalledWith(
                "lightingColorCtrl",
                "moveColorTemp",
                {movemode: 0, rate: 1, minimum: 153, maximum: 370, optionsMask: 0, optionsOverride: 0},
                {},
            );
        });

        test("should handle string zero command", async () => {
            const converter = zhc.toZigbee.light_colortemp_move;
            await converter.convertSet(device.endpoints[0], "color_temp_move", "0", mockMeta);

            expect(device.endpoints[0].command).toHaveBeenCalledWith(
                "lightingColorCtrl",
                "moveColorTemp",
                {movemode: 0, rate: 1, minimum: 153, maximum: 370, optionsMask: 0, optionsOverride: 0},
                {},
            );
        });

        test("should handle string up command", async () => {
            const converter = zhc.toZigbee.light_colortemp_move;
            await converter.convertSet(device.endpoints[0], "color_temp_move", "up", mockMeta);

            expect(device.endpoints[0].command).toHaveBeenCalledWith(
                "lightingColorCtrl",
                "moveColorTemp",
                {movemode: 1, rate: 55, minimum: 153, maximum: 370, optionsMask: 0, optionsOverride: 0},
                {},
            );
        });

        test("should handle string one command", async () => {
            const converter = zhc.toZigbee.light_colortemp_move;
            await converter.convertSet(device.endpoints[0], "color_temp_move", "1", mockMeta);

            expect(device.endpoints[0].command).toHaveBeenCalledWith(
                "lightingColorCtrl",
                "moveColorTemp",
                {movemode: 1, rate: 55, minimum: 153, maximum: 370, optionsMask: 0, optionsOverride: 0},
                {},
            );
        });

        test("should handle string down command", async () => {
            const converter = zhc.toZigbee.light_colortemp_move;
            await converter.convertSet(device.endpoints[0], "color_temp_move", "down", mockMeta);

            expect(device.endpoints[0].command).toHaveBeenCalledWith(
                "lightingColorCtrl",
                "moveColorTemp",
                {movemode: 3, rate: 55, minimum: 153, maximum: 370, optionsMask: 0, optionsOverride: 0},
                {},
            );
        });

        test("should handle string up command with custom rate from meta.message", async () => {
            const converter = zhc.toZigbee.light_colortemp_move;
            const metaWithRate = {...mockMeta, message: {rate: 75}};
            await converter.convertSet(device.endpoints[0], "color_temp_move", "up", metaWithRate);

            expect(device.endpoints[0].command).toHaveBeenCalledWith(
                "lightingColorCtrl",
                "moveColorTemp",
                {movemode: 1, rate: 75, minimum: 153, maximum: 370, optionsMask: 0, optionsOverride: 0},
                {},
            );
        });

        test("should handle string down command with custom rate from meta.message", async () => {
            const converter = zhc.toZigbee.light_colortemp_move;
            const metaWithRate = {...mockMeta, message: {rate: 100}};
            await converter.convertSet(device.endpoints[0], "color_temp_move", "down", metaWithRate);

            expect(device.endpoints[0].command).toHaveBeenCalledWith(
                "lightingColorCtrl",
                "moveColorTemp",
                {movemode: 3, rate: 100, minimum: 153, maximum: 370, optionsMask: 0, optionsOverride: 0},
                {},
            );
        });

        test("should throw error for invalid string command", async () => {
            const converter = zhc.toZigbee.light_colortemp_move;

            await expect(converter.convertSet(device.endpoints[0], "color_temp_move", "invalid", mockMeta)).rejects.toThrow(
                'color_temp_move: invalid string value "invalid". Expected "stop", "release", "0", "up", "1", or "down"',
            );
        });

        test("should handle object with positive rate and constraints", async () => {
            const converter = zhc.toZigbee.light_colortemp_move;
            await converter.convertSet(
                device.endpoints[0],
                "color_temp_move",
                {
                    rate: 30,
                    minimum: 150,
                    maximum: 500,
                },
                mockMeta,
            );

            expect(device.endpoints[0].command).toHaveBeenCalledWith(
                "lightingColorCtrl",
                "moveColorTemp",
                {movemode: 1, rate: 30, minimum: 150, maximum: 500, optionsMask: 0, optionsOverride: 0},
                {},
            );
        });

        test("should handle object with negative rate and constraints", async () => {
            const converter = zhc.toZigbee.light_colortemp_move;
            await converter.convertSet(
                device.endpoints[0],
                "color_temp_move",
                {
                    rate: -25,
                    minimum: 250,
                    maximum: 454,
                },
                mockMeta,
            );

            expect(device.endpoints[0].command).toHaveBeenCalledWith(
                "lightingColorCtrl",
                "moveColorTemp",
                {movemode: 3, rate: 25, minimum: 250, maximum: 454, optionsMask: 0, optionsOverride: 0},
                {},
            );
        });

        test("should handle object with zero rate (stop)", async () => {
            const converter = zhc.toZigbee.light_colortemp_move;
            await converter.convertSet(
                device.endpoints[0],
                "color_temp_move",
                {
                    rate: 0,
                    minimum: 200,
                    maximum: 400,
                },
                mockMeta,
            );

            expect(device.endpoints[0].command).toHaveBeenCalledWith(
                "lightingColorCtrl",
                "moveColorTemp",
                {movemode: 0, rate: 1, minimum: 200, maximum: 400, optionsMask: 0, optionsOverride: 0},
                {},
            );
        });

        test("should handle object with only rate (no constraints)", async () => {
            const converter = zhc.toZigbee.light_colortemp_move;
            await converter.convertSet(
                device.endpoints[0],
                "color_temp_move",
                {
                    rate: 15,
                },
                mockMeta,
            );

            expect(device.endpoints[0].command).toHaveBeenCalledWith(
                "lightingColorCtrl",
                "moveColorTemp",
                {movemode: 1, rate: 15, minimum: 0, maximum: 600, optionsMask: 0, optionsOverride: 0},
                {},
            );
        });

        test("should handle object with only minimum constraint", async () => {
            const converter = zhc.toZigbee.light_colortemp_move;
            await converter.convertSet(
                device.endpoints[0],
                "color_temp_move",
                {
                    rate: 20,
                    minimum: 100,
                },
                mockMeta,
            );

            expect(device.endpoints[0].command).toHaveBeenCalledWith(
                "lightingColorCtrl",
                "moveColorTemp",
                {movemode: 1, rate: 20, minimum: 100, maximum: 600, optionsMask: 0, optionsOverride: 0},
                {},
            );
        });

        test("should handle object with only maximum constraint", async () => {
            const converter = zhc.toZigbee.light_colortemp_move;
            await converter.convertSet(
                device.endpoints[0],
                "color_temp_move",
                {
                    rate: 35,
                    maximum: 450,
                },
                mockMeta,
            );

            expect(device.endpoints[0].command).toHaveBeenCalledWith(
                "lightingColorCtrl",
                "moveColorTemp",
                {movemode: 1, rate: 35, minimum: 0, maximum: 450, optionsMask: 0, optionsOverride: 0},
                {},
            );
        });

        test("should throw error if object missing rate property", async () => {
            const converter = zhc.toZigbee.light_colortemp_move;

            await expect(
                converter.convertSet(
                    device.endpoints[0],
                    "color_temp_move",
                    {
                        minimum: 150,
                        maximum: 500,
                    },
                    mockMeta,
                ),
            ).rejects.toThrow("color_temp_move: object must contain 'rate' property");
        });

        test("should throw error if minimum >= maximum", async () => {
            const converter = zhc.toZigbee.light_colortemp_move;

            await expect(
                converter.convertSet(
                    device.endpoints[0],
                    "color_temp_move",
                    {
                        rate: 30,
                        minimum: 500,
                        maximum: 400,
                    },
                    mockMeta,
                ),
            ).rejects.toThrow("color_temp_move: minimum (500) must be less than maximum (400)");
        });

        test("should throw error if minimum equals maximum", async () => {
            const converter = zhc.toZigbee.light_colortemp_move;

            await expect(
                converter.convertSet(
                    device.endpoints[0],
                    "color_temp_move",
                    {
                        rate: 30,
                        minimum: 300,
                        maximum: 300,
                    },
                    mockMeta,
                ),
            ).rejects.toThrow("color_temp_move: minimum (300) must be less than maximum (300)");
        });

        test("should throw error for invalid input type", async () => {
            const converter = zhc.toZigbee.light_colortemp_move;

            await expect(converter.convertSet(device.endpoints[0], "color_temp_move", true, mockMeta)).rejects.toThrow(
                "color_temp_move: invalid value type. Expected number, string, or object with rate property",
            );
        });

        test("should handle colortemp_move key", async () => {
            const converter = zhc.toZigbee.light_colortemp_move;
            await converter.convertSet(device.endpoints[0], "colortemp_move", 25, mockMeta);

            expect(device.endpoints[0].command).toHaveBeenCalledWith(
                "lightingColorCtrl",
                "moveColorTemp",
                {movemode: 1, rate: 25, minimum: 0, maximum: 600, optionsMask: 0, optionsOverride: 0},
                {},
            );
        });
    });

    describe("cover_state", () => {
        let device: ReturnType<typeof mockDevice>;

        beforeEach(() => {
            device = mockDevice({modelID: "test_cover", endpoints: [{ID: 1}]});
        });

        const makeMeta = (options: KeyValue = {}, mappedMeta: KeyValue = {}): Tz.Meta => ({
            state: {},
            device,
            message: null,
            // @ts-expect-error mock
            mapped: {meta: mappedMeta},
            options,
            publish: null,
            endpoint_name: null,
        });

        test("sends upOpen for open and downClose for close by default", async () => {
            const converter = zhc.toZigbee.cover_state;
            await converter.convertSet(device.endpoints[0], "state", "open", makeMeta());
            expect(device.endpoints[0].command).toHaveBeenCalledWith("closuresWindowCovering", "upOpen", {}, {});

            await converter.convertSet(device.endpoints[0], "state", "close", makeMeta());
            expect(device.endpoints[0].command).toHaveBeenCalledWith("closuresWindowCovering", "downClose", {}, {});
        });

        test("invert_cover does not swap open and close commands", async () => {
            const converter = zhc.toZigbee.cover_state;
            await converter.convertSet(device.endpoints[0], "state", "open", makeMeta({invert_cover: true}));
            expect(device.endpoints[0].command).toHaveBeenCalledWith("closuresWindowCovering", "upOpen", {}, {});

            await converter.convertSet(device.endpoints[0], "state", "close", makeMeta({invert_cover: true}));
            expect(device.endpoints[0].command).toHaveBeenCalledWith("closuresWindowCovering", "downClose", {}, {});
        });

        test("stop is unaffected by invert_cover", async () => {
            const converter = zhc.toZigbee.cover_state;
            await converter.convertSet(device.endpoints[0], "state", "stop", makeMeta({invert_cover: true}));
            expect(device.endpoints[0].command).toHaveBeenCalledWith("closuresWindowCovering", "stop", {}, {});
        });

        test("device-level coverInverted meta does not affect which raw command is sent", async () => {
            const converter = zhc.toZigbee.cover_state;
            await converter.convertSet(device.endpoints[0], "state", "open", makeMeta({}, {coverInverted: true}));
            expect(device.endpoints[0].command).toHaveBeenCalledWith("closuresWindowCovering", "upOpen", {}, {});

            await converter.convertSet(device.endpoints[0], "state", "close", makeMeta({}, {coverInverted: true}));
            expect(device.endpoints[0].command).toHaveBeenCalledWith("closuresWindowCovering", "downClose", {}, {});
        });

        test("coverInverted meta combined with invert_cover still sends unswapped commands", async () => {
            const converter = zhc.toZigbee.cover_state;
            await converter.convertSet(device.endpoints[0], "state", "open", makeMeta({invert_cover: true}, {coverInverted: true}));
            expect(device.endpoints[0].command).toHaveBeenCalledWith("closuresWindowCovering", "upOpen", {}, {});

            await converter.convertSet(device.endpoints[0], "state", "close", makeMeta({invert_cover: true}, {coverInverted: true}));
            expect(device.endpoints[0].command).toHaveBeenCalledWith("closuresWindowCovering", "downClose", {}, {});
        });

        test("stop is unaffected by coverInverted meta, with or without invert_cover", async () => {
            const converter = zhc.toZigbee.cover_state;
            await converter.convertSet(device.endpoints[0], "state", "stop", makeMeta({}, {coverInverted: true}));
            expect(device.endpoints[0].command).toHaveBeenCalledWith("closuresWindowCovering", "stop", {}, {});

            await converter.convertSet(device.endpoints[0], "state", "stop", makeMeta({invert_cover: true}, {coverInverted: true}));
            expect(device.endpoints[0].command).toHaveBeenCalledWith("closuresWindowCovering", "stop", {}, {});
        });

        test("real coverInverted device (Smartwings WM25L-Z) sends unswapped commands, with and without invert_cover", async () => {
            const smartwingsDevice = mockDevice({
                modelID: "WM25/L-Z",
                endpoints: [{ID: 1, inputClusters: ["closuresWindowCovering", "genPowerCfg"]}],
            });
            const definition = await zhc.findByDevice(smartwingsDevice);
            expect(definition?.meta?.coverInverted).toBe(true);

            const makeSmartwingsMeta = (options: KeyValue): Tz.Meta => ({
                state: {},
                device: smartwingsDevice,
                message: null,
                mapped: definition,
                options,
                publish: null,
                endpoint_name: null,
            });

            await zhc.toZigbee.cover_state.convertSet(smartwingsDevice.endpoints[0], "state", "open", makeSmartwingsMeta({}));
            expect(smartwingsDevice.endpoints[0].command).toHaveBeenCalledWith("closuresWindowCovering", "upOpen", {}, {});

            await zhc.toZigbee.cover_state.convertSet(smartwingsDevice.endpoints[0], "state", "open", makeSmartwingsMeta({invert_cover: true}));
            expect(smartwingsDevice.endpoints[0].command).toHaveBeenCalledWith("closuresWindowCovering", "upOpen", {}, {});
        });
    });

    describe("cover_position_tilt", () => {
        let device: ReturnType<typeof mockDevice>;

        beforeEach(() => {
            device = mockDevice({modelID: "test_cover", endpoints: [{ID: 1}]});
        });

        const makeMeta = (options: KeyValue = {}, mappedMeta: KeyValue = {}): Tz.Meta => ({
            state: {},
            device,
            message: null,
            // @ts-expect-error mock
            mapped: {meta: mappedMeta},
            options,
            publish: null,
            endpoint_name: null,
        });

        test("sends the inverted percentage by default (position 100 -> device value 0)", async () => {
            const converter = zhc.toZigbee.cover_position_tilt;
            const result = await converter.convertSet(device.endpoints[0], "position", 100, makeMeta());
            expect(device.endpoints[0].command).toHaveBeenCalledWith("closuresWindowCovering", "goToLiftPercentage", {percentageliftvalue: 0}, {});
            expect(result).toStrictEqual({state: {position: 100}});
        });

        test("invert_cover sends the value through unchanged", async () => {
            const converter = zhc.toZigbee.cover_position_tilt;
            await converter.convertSet(device.endpoints[0], "position", 100, makeMeta({invert_cover: true}));
            expect(device.endpoints[0].command).toHaveBeenCalledWith("closuresWindowCovering", "goToLiftPercentage", {percentageliftvalue: 100}, {});
        });

        test("device-level coverInverted meta combines with invert_cover", async () => {
            const converter = zhc.toZigbee.cover_position_tilt;
            await converter.convertSet(device.endpoints[0], "position", 100, makeMeta({}, {coverInverted: true}));
            expect(device.endpoints[0].command).toHaveBeenCalledWith("closuresWindowCovering", "goToLiftPercentage", {percentageliftvalue: 100}, {});
        });

        test("tilt uses goToTiltPercentage", async () => {
            const converter = zhc.toZigbee.cover_position_tilt;
            await converter.convertSet(device.endpoints[0], "tilt", 30, makeMeta());
            expect(device.endpoints[0].command).toHaveBeenCalledWith("closuresWindowCovering", "goToTiltPercentage", {percentagetiltvalue: 70}, {});
        });

        test("cover_position_tilt_disable_report suppresses the optimistic state", async () => {
            const converter = zhc.toZigbee.cover_position_tilt;
            const result = await converter.convertSet(device.endpoints[0], "position", 100, makeMeta({cover_position_tilt_disable_report: true}));
            expect(result).toBeUndefined();
        });
    });

    describe("on_off", () => {
        let device: ReturnType<typeof mockDevice>;
        let meta: Tz.Meta;

        beforeEach(async () => {
            vi.clearAllMocks();
            device = mockDevice({modelID: "lumi.plug", endpoints: [{ID: 1, inputClusters: ["genOnOff"]}]});
            const mapped = await zhc.findByDevice(device);
            meta = {state: {}, device, message: {}, mapped, options: {}, endpoint_name: null, publish: null, deviceExposesChanged: () => {}};
        });

        test("sends on_time and off_wait_time in tenths of a second", async () => {
            meta.message = {state: "ON", on_time: 6553.4, off_wait_time: 1.5};
            await zhc.toZigbee.on_off.convertSet(device.endpoints[0], "state", "ON", meta);
            expect(device.endpoints[0].command).toHaveBeenCalledWith(
                "genOnOff",
                "onWithTimedOff",
                {ctrlbits: 0, ontime: 65534, offwaittime: 15},
                expect.any(Object),
            );
        });

        test.each([
            ["on_time", 10800],
            ["on_time", 6553.5],
            ["on_time", -1],
            ["off_wait_time", 10800],
            ["off_wait_time", -1],
        ])("rejects %s %d outside the ZCL range", async (key, value) => {
            meta.message = {state: "ON", [key]: value};
            await expect(zhc.toZigbee.on_off.convertSet(device.endpoints[0], "state", "ON", meta)).rejects.toThrow(
                `The ${key} value must be between 0 and 6553.4, got '${value}'`,
            );
            expect(device.endpoints[0].command).not.toHaveBeenCalled();
        });
    });

    describe("light_onoff_brightness", () => {
        beforeEach(() => {
            globalStore.clear();
        });

        test("Flow with device having moveToLevelWithOnOffDisable=true and noOffTransitionWhenOff=true", async () => {
            const device = mockDevice({modelID: "CK-BL702-AL-01(7009_Z102LG03-1)", endpoints: [{ID: 1, meta: {onLevelSupported: false}}]});
            const mapped = await zhc.findByDevice(device);
            let meta: Tz.Meta = {state: {}, device, message: {}, mapped, options: {}, endpoint_name: null, publish: null};

            meta = {...meta, message: {state: "ON", transition: 1.0}, state: {state: "OFF"}};
            await zhc.toZigbee.light_onoff_brightness.convertSet(device.endpoints[0], "state", "off", meta);
            expect(device.endpoints[0].command).toHaveBeenCalledTimes(2);
            expect(device.endpoints[0].command).toHaveBeenNthCalledWith(
                1,
                "genLevelCtrl",
                "moveToLevel",
                {level: 254, optionsMask: 1, optionsOverride: 1, transtime: 10},
                {},
            );
            expect(device.endpoints[0].command).toHaveBeenNthCalledWith(2, "genOnOff", "on", {}, {});

            meta = {...meta, message: {state: "OFF", transition: 1.0}, state: {state: "ON"}};
            await zhc.toZigbee.light_onoff_brightness.convertSet(device.endpoints[0], "state", "off", meta);
            expect(device.endpoints[0].command).toHaveBeenCalledTimes(3);
            expect(device.endpoints[0].command).toHaveBeenNthCalledWith(3, "genOnOff", "off", {}, {});

            meta = {...meta, message: {state: "OFF", transition: 1.0}, state: {state: "OFF"}};
            await zhc.toZigbee.light_onoff_brightness.convertSet(device.endpoints[0], "state", "off", meta);
            expect(device.endpoints[0].command).toHaveBeenCalledTimes(4);
            expect(device.endpoints[0].command).toHaveBeenNthCalledWith(4, "genOnOff", "off", {}, {});
        });

        const turnOn = async (manufacturerName: string, message: Tz.Meta["message"], state: string) => {
            const device = mockDevice({modelID: "TS0505B", manufacturerName, endpoints: [{ID: 1, meta: {onLevelSupported: false}}]});
            const mapped = await zhc.findByDevice(device);
            const meta: Tz.Meta = {state: {state, brightness: 200}, device, message, mapped, options: {}, endpoint_name: null, publish: null};
            const converter = mapped.toZigbee.find((c) => c.key.includes("state") && c.key.includes("brightness"));
            await converter.convertSet(device.endpoints[0], "state", "ON", meta);
            return vi.mocked(device.endpoints[0].command).mock.calls.map(([cluster, command, payload]) => [cluster, command, payload]);
        };

        test("MiBoxer SZ5 turns on before restoring the level on a plain on", async () => {
            expect(await turnOn("_TZB210_w9hcix2r", {state: "ON"}, "OFF")).toStrictEqual([
                ["genOnOff", "on", {}],
                ["genLevelCtrl", "moveToLevel", {level: 200, transtime: 1, optionsMask: 0, optionsOverride: 0}],
            ]);
        });

        test("MiBoxer E3-ZR sets the level before turning on on a plain on", async () => {
            expect(await turnOn("_TZB210_yatkpuha", {state: "ON"}, "OFF")).toStrictEqual([
                ["genLevelCtrl", "moveToLevel", {level: 200, transtime: 1, optionsMask: 1, optionsOverride: 1}],
                ["genOnOff", "on", {}],
            ]);
        });

        test("other TS0505B_1 uses moveToLevelWithOnOff on a plain on", async () => {
            expect(await turnOn("_TZ3000_quqaeew6", {state: "ON"}, "OFF")).toStrictEqual([
                ["genLevelCtrl", "moveToLevelWithOnOff", {level: 200, transtime: 1, optionsMask: 0, optionsOverride: 0}],
            ]);
        });

        test("TS0505B_1 restores the level on a plain on after being turned off with a transition", async () => {
            globalStore.putValue("0x12345678_1", "turnedOffWithTransition", true);
            globalStore.putValue("0x12345678_1", "brightness", 120);
            expect(await turnOn("_TZ3000_quqaeew6", {state: "ON"}, "OFF")).toStrictEqual([
                ["genLevelCtrl", "moveToLevelWithOnOff", {level: 120, transtime: 1, optionsMask: 0, optionsOverride: 0}],
            ]);
        });

        test("TS0505B_1 still uses the shortest transition when transition 0 is requested", async () => {
            expect(await turnOn("_TZ3000_quqaeew6", {state: "ON", transition: 0}, "OFF")).toStrictEqual([
                ["genLevelCtrl", "moveToLevelWithOnOff", {level: 200, transtime: 1, optionsMask: 0, optionsOverride: 0}],
            ]);
        });

        test("MiBoxer SZ5 turns on before setting the level when a brightness is requested", async () => {
            expect(await turnOn("_TZB210_w9hcix2r", {state: "ON", brightness: 45}, "OFF")).toStrictEqual([
                ["genOnOff", "on", {}],
                ["genLevelCtrl", "moveToLevel", {level: 45, transtime: 1, optionsMask: 0, optionsOverride: 0}],
            ]);
        });

        test("MiBoxer SZ5 does not send on when already on", async () => {
            expect(await turnOn("_TZB210_w9hcix2r", {state: "ON", brightness: 45}, "ON")).toStrictEqual([
                ["genLevelCtrl", "moveToLevel", {level: 45, transtime: 1, optionsMask: 0, optionsOverride: 0}],
            ]);
        });

        test("MiBoxer E3-ZR still sets the level before turning on", async () => {
            expect(await turnOn("_TZB210_yatkpuha", {state: "ON", brightness: 45}, "OFF")).toStrictEqual([
                ["genLevelCtrl", "moveToLevel", {level: 45, transtime: 1, optionsMask: 1, optionsOverride: 1}],
                ["genOnOff", "on", {}],
            ]);
        });
    });

    describe("light_color", () => {
        test("xy color only device (given by color mode explicitly) should be able to receive hsv color by converting color before", async () => {
            const device = mockDevice({
                modelID: "xy_only_light",
                manufacturerName: "ACME-inc",
                endpoints: [
                    {
                        ID: 1,
                        inputClusters: ["genOnOff", "genLevelCtrl", "lightingColorCtrl"],
                        meta: {
                            color: {mode: ["xy"]},
                        },
                    },
                ],
            });

            const definition = await zhc.findByDevice(device);

            const meta: Tz.Meta = {
                state: {},
                device,
                message: {
                    color: {h: 200, s: 50, v: 100}, // Input HSV color (blue with some saturation)
                    transition: 1.0,
                },
                mapped: definition,
                options: {hue_correction: []},
                publish: null,
                endpoint_name: null,
            };

            const converter = zhc.toZigbee.light_color;
            await converter.convertSet(device.endpoints[0], "color", meta.message.color, meta);

            const expectedX = 16895;
            const expectedY = 20257;

            // assert that the command was called with the correct cluster, command, and payload
            expect(device.endpoints[0].command).toHaveBeenCalledWith(
                "lightingColorCtrl",
                "moveToColor",
                expect.objectContaining({
                    colorx: expectedX,
                    colory: expectedY,
                    transtime: 10,
                    optionsMask: 0,
                    optionsOverride: 0,
                }),
                {},
            );

            // ensure that other color commands like moveToHueAndSaturation or moveToColorTemp were NOT called
            expect(device.endpoints[0].command).not.toHaveBeenCalledWith("lightingColorCtrl", "moveToHueAndSaturation", {}, {});
            expect(device.endpoints[0].command).not.toHaveBeenCalledWith("lightingColorCtrl", "moveToColorTemp", {}, {});
        });

        test("xy color only device (generic color device) should be able to receive hsv color by converting color before", async () => {
            const device = mockDevice({
                modelID: "xy_only_light",
                manufacturerName: "ACME-inc",
                endpoints: [
                    {
                        ID: 1,
                        inputClusters: ["genOnOff", "genLevelCtrl", "lightingColorCtrl"],
                        meta: {
                            color: true,
                        },
                    },
                ],
            });

            const definition = await zhc.findByDevice(device);

            const meta: Tz.Meta = {
                state: {},
                device,
                message: {
                    color: {h: 200, s: 50, v: 100}, // Input HSV color (blue with some saturation)
                    transition: 1.0,
                },
                mapped: definition,
                options: {hue_correction: []},
                publish: null,
                endpoint_name: null,
            };

            const converter = zhc.toZigbee.light_color;
            await converter.convertSet(device.endpoints[0], "color", meta.message.color, meta);

            const expectedX = 16895;
            const expectedY = 20257;

            // assert that the command was called with the correct cluster, command, and payload
            expect(device.endpoints[0].command).toHaveBeenCalledWith(
                "lightingColorCtrl",
                "moveToColor",
                expect.objectContaining({
                    colorx: expectedX,
                    colory: expectedY,
                    transtime: 10,
                    optionsMask: 0,
                    optionsOverride: 0,
                }),
                {},
            );

            // ensure that other color commands like moveToHueAndSaturation or moveToColorTemp were NOT called
            expect(device.endpoints[0].command).not.toHaveBeenCalledWith("lightingColorCtrl", "moveToHueAndSaturation", {}, {});
            expect(device.endpoints[0].command).not.toHaveBeenCalledWith("lightingColorCtrl", "moveToColorTemp", {}, {});
        });
    });

    describe("thermostat_ac_louver_position", () => {
        let device: ReturnType<typeof mockDevice>;

        beforeEach(() => {
            vi.clearAllMocks();
            device = mockDevice({modelID: "test_device", manufacturerName: "test_manufacturer", endpoints: [{ID: 1}]});
        });

        test.each([
            ["fully_closed", 1],
            ["fully_open", 2],
            ["quarter_open", 3],
            ["half_open", 4],
            ["three_quarters_open", 5],
        ])("writes %s as %d", async (value, expected) => {
            const converter = zhc.toZigbee.thermostat_ac_louver_position;
            const result = await converter.convertSet(device.endpoints[0], "ac_louver_position", value, {} as Tz.Meta);

            expect(device.endpoints[0].write).toHaveBeenCalledWith("hvacThermostat", {acLouverPosition: expected});
            expect(result).toStrictEqual({state: {ac_louver_position: value}});
        });
    });

    describe("zcl_command", () => {
        const convertSet = zhc.toZigbee.zcl_command.convertSet;
        const options = {manufacturerCode: Zcl.ManufacturerCode.SIGNIFY_NETHERLANDS_B_V};
        const endpoint = mockDevice({modelID: "test_device", endpoints: [{ID: 1}]}).endpoints[0];
        let group: Group;

        beforeAll(() => {
            group = Group.create(1);
        });

        beforeEach(() => {
            group.command = vi.fn();
            endpoint.zclCommand = vi.fn();
        });

        // biome-ignore lint/suspicious/noExplicitAny: mock call arguments
        const encode = ([cluster, command, payload, opts]: any[]) =>
            Zcl.Frame.create(Zcl.FrameType.SPECIFIC, Zcl.Direction.CLIENT_TO_SERVER, true, opts.manufacturerCode, 1, command, cluster, payload, {});

        test("sends command to group", async () => {
            const payload = {groupid: 1, sceneid: 4};
            await convertSet(group, "zclcommand", {cluster: "genScenes", command: "recall", payload}, null);
            expect(group.command).toHaveBeenCalledWith("genScenes", "recall", payload, {});
        });

        test.each([5, "genScenes"])("sends payload_bytes as-is with cluster %s", async (cluster) => {
            const value = {cluster, command: 2, payload_bytes: [0x00, 0xff, 0x80], options};
            await convertSet(group, "zclcommand", value, null);
            await convertSet(endpoint, "zclcommand", value, null);

            for (const mock of [vi.mocked(group.command), vi.mocked(endpoint.zclCommand)]) {
                const frame = encode(mock.mock.calls[0]);
                expect(frame.cluster.ID).toStrictEqual(5);
                // frame control, manufacturer code (2), transaction, command, payload
                expect(frame.toBuffer()).toStrictEqual(Buffer.from([0x15, 0x0b, 0x10, 1, 2, 0x00, 0xff, 0x80]));
            }
        });

        test.each([
            ["hex string", {payload_bytes: "00ff80"}],
            ["out of range byte", {payload_bytes: [256]}],
            ["command name", {command: "recall", payload_bytes: [1]}],
            ["unknown cluster", {cluster: "unknown", payload_bytes: [1]}],
            ["global frame", {frametype: Zcl.FrameType.GLOBAL}],
        ])("rejects %s", async (_name, value) => {
            await expect(convertSet(group, "zclcommand", {cluster: 5, command: 2, ...value}, null)).rejects.toThrow();
            expect(group.command).not.toHaveBeenCalled();
        });
    });
});
