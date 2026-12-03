import {describe, expect, it, vi} from "vitest";
import {Zcl} from "zigbee-herdsman";
import {findByDevice} from "../src/index";
import type {Fz} from "../src/lib/types";
import {mockDevice} from "./utils";

// Frames captured from an SR260 (firmware 2.2.50) joined to an EM357 coordinator.
const COORDINATOR = "0x000fff0000622978";

const sr260 = async () => {
    const device = mockDevice(
        {
            modelID: "C4-Zigbee",
            manufacturerID: 0xabcd,
            ieeeAddr: "0x000fff00005a90e5",
            endpoints: [
                {ID: 1, inputClusters: ["genPowerCfg", "genBasic"]},
                {ID: 2, inputClusters: []},
                {ID: 0xc5, inputClusters: []},
            ],
        },
        "EndDevice",
    );
    const definition = await findByDevice(device);
    return {device, definition};
};

const convert = async (cluster: string, type: string, endpointId: number, data: unknown) => {
    const {device, definition} = await sr260();
    device.meta.c4Coordinator = COORDINATOR;
    const endpoint = device.getEndpoint(endpointId);
    const results = [];
    for (const c of definition.fromZigbee.filter((c) => c.cluster === cluster && c.type.includes(type))) {
        const msg = {data, endpoint, device, type, cluster, linkquality: 255, groupID: 0, meta: {}} as unknown as Fz.Message;
        results.push(await c.convert(definition, msg, () => {}, {}, {state: {}, device} as unknown as Fz.Meta));
    }
    return {endpoint, results: results.filter((r) => r !== undefined)};
};

const text = (s: string) => Buffer.from(`${s}\r\n`, "latin1");

describe("Control4 SR260", () => {
    it("turns its text frames into actions and battery", async () => {
        const decode = async (s: string) => (await convert("genPowerCfg", "raw", 0xc5, text(s))).results[0];
        expect(await decode("0t422c sa c4.zr.bb 02 0000 0000")).toStrictEqual({action: "control4_press"});
        expect(await decode("0tecf3 sa c4.zr.bh 0c 0000 0000")).toStrictEqual({action: "volume_up_hold"});
        expect(await decode("0tecfa sa c4.zr.be 0c 0000 0000")).toStrictEqual({action: "volume_up_release"});
        expect(await decode("0t4236 sa c4.zr.bb 31 0000 0000 00000000")).toStrictEqual({action: "pound_press"});
        expect(await decode("0t422b sa c4.zr.mot")).toStrictEqual({action: "wake"});
        expect(await decode("0tece9 sa c4.zr.bl 4d")).toStrictEqual({battery: 77});
        // A controller's reply, an unknown key, a menu announcement: nothing.
        expect(await decode("0r0001 000")).toBeUndefined();
        expect(await decode("0t0001 sa c4.zr.bb 32 0000 0000")).toBeUndefined();
        expect(await decode("0t0001 sa c4.ln.is 0001 0003 0001")).toBeUndefined();
    });

    it("answers the identity read on its own profile", async () => {
        const {device, definition} = await sr260();
        device.meta.c4Coordinator = COORDINATOR;
        await definition.onEvent?.({type: "start", data: {device, state: {}, options: {}, deviceExposesChanged: () => {}}});
        const endpoint = device.getEndpoint(2);
        const readResponse = vi.spyOn(endpoint, "readResponse").mockResolvedValue(undefined);
        const read = (attrIds: number[]) =>
            device.customReadResponse?.(
                Zcl.Frame.create(
                    Zcl.FrameType.GLOBAL,
                    Zcl.Direction.CLIENT_TO_SERVER,
                    false,
                    undefined,
                    0x75,
                    "read",
                    "genPowerCfg",
                    attrIds.map((attrId) => ({attrId})),
                    {},
                ),
                endpoint,
            );
        expect(read([0x0008, 0x0009, 0x000a])).toBe(true);
        expect(read([0x000c, 0x0001])).toBe(true);
        const options = {profileId: 0xc25d, srcEndpoint: 2, disableDefaultResponse: true};
        expect(readResponse.mock.calls).toStrictEqual([
            [
                "genPowerCfg",
                0x75,
                {
                    8: {value: 0, type: Zcl.DataType.UINT16},
                    9: {value: COORDINATOR, type: Zcl.DataType.IEEE_ADDR},
                    10: {value: 2, type: Zcl.DataType.UINT8},
                },
                options,
            ],
            ["genPowerCfg", 0x75, {12: {value: undefined, type: Zcl.DataType.NO_DATA}, 1: {value: undefined, type: Zcl.DataType.NO_DATA}}, options],
        ]);
        // Reads on other endpoints are left to zigbee-herdsman.
        expect(
            device.customReadResponse?.(Zcl.Frame.create(0, 0, false, undefined, 1, "read", "genPowerCfg", [{attrId: 0}], {}), device.getEndpoint(1)),
        ).toBe(false);
    });

    it("answers its check-in with the identity", async () => {
        const {device, definition} = await sr260();
        device.meta.c4Coordinator = COORDINATOR;
        const endpoint = device.getEndpoint(2);
        const report = vi.spyOn(endpoint, "report").mockResolvedValue(undefined);
        const converter = definition.fromZigbee.find((c) => c.cluster === "genPowerCfg" && c.type.includes("attributeReport"));
        const checkin = {4: "2.2.50", 5: 7, 6: 6424, 7: "c4:control4_sr260:C4-SR260"};
        const msg = {data: checkin, endpoint, device, type: "attributeReport", cluster: "genPowerCfg", meta: {}} as unknown as Fz.Message;
        await converter?.convert(definition, msg, () => {}, {}, {state: {}, device} as unknown as Fz.Meta);
        expect(report.mock.calls).toStrictEqual([
            [
                "genPowerCfg",
                {
                    8: {value: 0, type: Zcl.DataType.UINT16},
                    9: {value: COORDINATOR, type: Zcl.DataType.IEEE_ADDR},
                    10: {value: 2, type: Zcl.DataType.UINT8},
                },
                {profileId: 0xc25d, srcEndpoint: 2, disableDefaultResponse: true},
            ],
        ]);
    });
});

describe("Control4 SR260 screen", () => {
    // The bytes a zclCommand call puts on the air, as the remote reads them, with the sequence number masked.
    const sent = (zclCommand: ReturnType<typeof vi.fn>) =>
        zclCommand.mock.calls.map(([cluster, command, payload, options]) =>
            Zcl.Frame.create(
                Zcl.FrameType.GLOBAL,
                Zcl.Direction.CLIENT_TO_SERVER,
                options.disableDefaultResponse,
                undefined,
                options.transactionSequenceNumber,
                command,
                cluster,
                payload,
                {},
                options.reservedBits,
            )
                .toBuffer()
                .toString("latin1")
                .replace(/^0(.)[0-9a-f]{4}/, "0$1####"),
        );

    it("sends its rows, messages, beep and screen settings", async () => {
        const {device, definition} = await sr260();
        const zclCommand = vi.spyOn(device.getEndpoint(1), "zclCommand").mockResolvedValue(undefined);
        const tz = (key: string) => definition.toZigbee.find((c) => c.key?.includes(key));
        const meta = (key: string, state = {}) => ({device, state, message: {}, mapped: definition}) as never;
        const set = (key: string, value: unknown, state = {}) => tz(key)?.convertSet?.(device.getEndpoint(1), key, value, meta(key, state));
        expect(await set("room_name", "Den")).toStrictEqual({state: {room_name: "Den"}});
        await set("active_source", "Radio", {room_name: "Den"});
        await set("message", 'Hi "there"');
        await set("beep", 3);
        expect(await set("screen_brightness", 100)).toStrictEqual({state: {screen_brightness: 100}});
        await tz("awake_time")?.convertGet?.(device.getEndpoint(1), "awake_time", meta("awake_time"));
        expect(sent(zclCommand)).toStrictEqual([
            '0s#### c4.ln.ri "Den" ""\r\n',
            '0s#### c4.ln.ri "Den" "Radio"\r\n',
            '0i#### c4.ln.dm 05 "Hi there"\r\n',
            "0i#### c4.zr.fr 01 03\r\n",
            "0s#### c4.zr.blb 64\r\n",
            "0g#### c4.zr.st\r\n",
        ]);
        const fzRaw = definition.fromZigbee.find((c) => c.type.includes("raw"));
        const msg = {
            data: text("0r0207 000 c4.zr.st 0f"),
            endpoint: device.getEndpoint(0xc5),
            device,
            type: "raw",
            meta: {},
        } as unknown as Fz.Message;
        expect(await fzRaw?.convert(definition, msg, () => {}, {}, {state: {}, device} as unknown as Fz.Meta)).toStrictEqual({awake_time: 15});
    });

    it("puts the clock and rows back when it reads the identity after a rejoin", async () => {
        const {device, definition} = await sr260();
        device.meta.c4Coordinator = COORDINATOR;
        vi.spyOn(device, "save").mockImplementation(() => {});
        const zclCommand = vi.spyOn(device.getEndpoint(1), "zclCommand").mockResolvedValue(undefined);
        vi.spyOn(device.getEndpoint(2), "readResponse").mockResolvedValue(undefined);
        await definition.toZigbee
            .find((c) => c.key?.includes("room_name"))
            ?.convertSet?.(device.getEndpoint(1), "room_name", "Den", {
                device,
                state: {active_source: "Radio"},
                message: {},
                mapped: definition,
            } as never);
        await definition.onEvent?.({type: "start", data: {device, state: {}, options: {}, deviceExposesChanged: () => {}}});
        zclCommand.mockClear();
        const read = Zcl.Frame.create(
            0,
            0,
            false,
            undefined,
            0x75,
            "read",
            "genPowerCfg",
            [8, 9, 10].map((attrId) => ({attrId})),
            {},
        );
        expect(device.customReadResponse?.(read, device.getEndpoint(2))).toBe(true);
        await vi.waitFor(() => expect(zclCommand).toHaveBeenCalledTimes(2));
        const lines = sent(zclCommand);
        expect(lines[0]).toMatch(/^0s#### c4\.zr\.tm [0-9a-f]{2} [0-9a-f]{2} [0-9a-f]{2} 01\r\n$/);
        expect(lines[1]).toBe('0s#### c4.ln.ri "Den" "Radio"\r\n');
    });
});
