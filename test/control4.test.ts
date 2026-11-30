import {describe, expect, it, vi} from "vitest";
import {Zcl} from "zigbee-herdsman";
import {findByDevice} from "../src/index";
import type {Fz} from "../src/lib/types";
import {mockDevice} from "./utils";

// Frames captured from an SR260 (firmware 2.2.50) joined to an EM357 coordinator.
const COORDINATOR = "0x000fff0000622978";

const sr260 = async (ieeeAddr = "0x000fff00005a90e5") => {
    const device = mockDevice(
        {
            modelID: "C4-Zigbee",
            manufacturerID: 0xabcd,
            ieeeAddr,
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
    // The bytes a zclCommand call puts on the air, as the remote reads them.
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
                .toString("latin1"),
        );
    const masked = (lines: string[]) => lines.map((l) => l.replace(/^0(.)[0-9a-f]{4}/, "0$1####"));

    let remotes = 0;
    const setup = async () => {
        const {device, definition} = await sr260(`0x000fff00000000${(++remotes).toString(16).padStart(2, "0")}`);
        vi.spyOn(device, "save").mockImplementation(() => {});
        const zclCommand = vi.spyOn(device.getEndpoint(1), "zclCommand").mockResolvedValue(undefined);
        const meta = (key: string, value?: unknown) => ({device, state: {}, message: {[key]: value}, mapped: definition}) as never;
        const set = (key: string, value: unknown) =>
            definition.toZigbee.find((c) => c.key?.includes(key))?.convertSet?.(device.getEndpoint(1), key, value, meta(key, value));
        const get = (key: string) => definition.toZigbee.find((c) => c.key?.includes(key))?.convertGet?.(device.getEndpoint(1), key, meta(key));
        const receive = async (s: string) => {
            const c = definition.fromZigbee.find((c) => c.type.includes("raw"));
            const msg = {
                data: text(s),
                endpoint: device.getEndpoint(0xc5),
                device,
                type: "raw",
                cluster: "genPowerCfg",
                meta: {},
            } as unknown as Fz.Message;
            return await c?.convert(definition, msg, () => {}, {}, {state: {}, device} as unknown as Fz.Meta);
        };
        return {device, zclCommand, set, get, receive};
    };

    it("sends its rows, colour and pop-up messages", async () => {
        const {zclCommand, set} = await setup();
        expect(await set("room_name", "Den")).toStrictEqual({state: {room_name: "Den"}});
        await set("active_source", "Radio");
        await set("text_color", "#ff0000");
        await set("message", 'Hi "there"');
        await set("message", {text: "Doorbell", duration: 20});
        expect(masked(sent(zclCommand))).toStrictEqual([
            '0s#### c4.ln.ri "Den" ""\r\n',
            '0s#### c4.ln.ri "Den" "Radio"\r\n',
            "0s#### c4.zr.tc e0\r\n",
            '0i#### c4.ln.dm 05 "Hi there"\r\n',
            '0i#### c4.ln.dm 14 "Doorbell"\r\n',
        ]);
    });

    it("beeps, shows the volume bar, and sets and reads its screen settings", async () => {
        const {zclCommand, set, get, receive} = await setup();
        await set("beep", 3);
        await set("volume_bar", 50);
        expect(await set("screen_brightness", 100)).toStrictEqual({state: {screen_brightness: 100}});
        expect(await set("awake_time", 30)).toStrictEqual({state: {awake_time: 30}});
        await get("screen_brightness");
        await get("awake_time");
        expect(masked(sent(zclCommand))).toStrictEqual([
            "0i#### c4.zr.fr 01 03\r\n",
            '0i#### c4.ln.sc 0a 0 64 32 "Volume"\r\n',
            "0s#### c4.zr.blb 64\r\n",
            "0s#### c4.zr.st 1e\r\n",
            "0g#### c4.zr.blb\r\n",
            "0g#### c4.zr.st\r\n",
        ]);
        expect(await receive("0r0201 000 c4.zr.blb 46")).toStrictEqual({screen_brightness: 70});
        expect(await receive("0r0207 000 c4.zr.st 0f")).toStrictEqual({awake_time: 15});
    });

    it("shows a menu with icons, answers its page requests and reports the pick", async () => {
        const {device, zclCommand, set, receive} = await setup();
        await set("show_list", {
            title: "Doors",
            items: [{label: "Front", icon: "locked"}, {label: "Garage", icon: "garage_open"}, "Back"],
            selected: 1,
        });
        await receive("0i6df2 c4.ln.gi 0002 0000 0003 00");
        expect(await receive("0t6e65 sa c4.ln.is 0002 0001 0001")).toStrictEqual({action: "list_select", list_index: 1, list_item: "Garage"});
        expect(device.meta.c4List).toBeUndefined();
        const lines = sent(zclCommand);
        expect(lines[0]).toMatch(/^0i[0-9a-f]{4} c4\.ln\.sl 0002 0003 0001 "\x81Doors"\r\n$/);
        expect(lines[1]).toBe('0r6df2 000 "\x17Front" "\x1aGarage" "\x01Back"\r\n');
        expect(lines[2]).toMatch(/^0i[0-9a-f]{4} c4\.ln\.le\r\n$/);
        await expect(set("show_list", {items: [{label: "X", icon: "rocket"}]})).rejects.toThrow(/Unknown icon 'rocket'/);
    });

    it("splits long pages and cancels", async () => {
        const {zclCommand, set, receive} = await setup();
        await set("show_list", {title: "Long", items: ["Living room", "Dining room", "Master bedroom", "Guest bedroom", "Basement"]});
        await receive("0i0001 c4.ln.gi 0002 0000 0005 00");
        const page = sent(zclCommand)[1];
        expect(page.length).toBeLessThanOrEqual(70);
        expect(page.startsWith('0r0001 000 "\x01Living room"')).toBe(true);
        expect(page).not.toContain("Basement");
        expect(await receive("0t0002 sa c4.ln.cn 0002 0000")).toStrictEqual({action: "list_cancel"});
        await set("show_list", {items: ["Next"]});
        expect(sent(zclCommand).at(-1)).toMatch(/c4\.ln\.sl 0003 0001 0000/);
    });

    it("puts its screen back on wake, re-showing only a menu sent before it", async () => {
        const {device, zclCommand, set, receive} = await setup();
        await set("room_name", "Den");
        await set("show_list", {title: "Rooms", items: ["A", "B"]});
        device.meta.c4List.sentAt -= 60000; // shown a minute ago
        zclCommand.mockClear();
        expect(await receive("0t422b sa c4.zr.mot")).toStrictEqual({action: "wake"});
        await vi.waitFor(() => expect(zclCommand).toHaveBeenCalledTimes(3));
        const lines = sent(zclCommand);
        expect(lines[0]).toMatch(/^0s[0-9a-f]{4} c4\.zr\.tm [0-9a-f]{2} [0-9a-f]{2} [0-9a-f]{2} 01\r\n$/);
        expect(lines[1]).toMatch(/c4\.ln\.ri "Den" ""/);
        expect(lines[2]).toMatch(/c4\.ln\.sl 0002 0002 0000 "\x81Rooms"/);

        // A menu shown after a wake is on screen already: the next wake moments later (or the identity read that
        // follows it) doesn't send it again.
        const other = await setup();
        await other.receive("0t422c sa c4.zr.mot");
        await vi.waitFor(() => expect(other.zclCommand).toHaveBeenCalledTimes(2));
        await other.set("show_list", {items: ["C"]});
        await other.receive("0t422d sa c4.zr.mot");
        await new Promise((r) => setTimeout(r, 50));
        expect(sent(other.zclCommand).filter((l) => l.includes("c4.ln.sl"))).toHaveLength(1);
    });
});
