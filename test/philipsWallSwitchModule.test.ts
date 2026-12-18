import {describe, expect, it, vi} from "vitest";
import {Zcl} from "zigbee-herdsman";
import {findByDevice} from "../src/index";
import type {Fz} from "../src/lib/types";
import {mockDevice} from "./utils";

// Configure runs on pairing, on a manual reconfigure and after every OTA update. It must not reset the
// device mode the user picked: the switch then acts like a rocker while the state still shows the old mode.
describe.each([
    ["RDM001", "929003017102"],
    ["RDM004", "929003017102"],
    ["ROM002", "9290042970A"],
])("Hue wall switch module %s", (modelID, model) => {
    async function configured() {
        const device = mockDevice({
            modelID,
            manufacturerName: "Signify Netherlands B.V.",
            endpoints: [{ID: 1, inputClusters: ["genBasic", "genPowerCfg", "genOnOff"]}],
        });
        vi.spyOn(device, "save").mockImplementation(() => {});
        const coordinator = mockDevice({modelID: "coordinator", endpoints: [{ID: 1}]}).getEndpoint(1);
        const definition = await findByDevice(device);
        const endpoint = device.getEndpoint(1);
        await definition.configure?.(device, coordinator, definition);
        return {device, definition, endpoint};
    }

    it("is the expected definition", async () => {
        const {definition} = await configured();

        expect(definition.model).toBe(model);
    });

    it("does not write the device mode on configure", async () => {
        const {endpoint} = await configured();

        const genBasicWrites = vi.mocked(endpoint.write).mock.calls.filter((call) => call[0] === "genBasic");
        expect(genBasicWrites).toStrictEqual([]);
    });

    it("reads the device mode on configure", async () => {
        const {endpoint} = await configured();

        expect(endpoint.read).toHaveBeenCalledWith("genBasic", ["deviceMode"], {manufacturerCode: Zcl.ManufacturerCode.SIGNIFY_NETHERLANDS_B_V});
    });

    it("publishes the device mode from the read response", async () => {
        const {device, definition, endpoint} = await configured();
        const converter = definition.fromZigbee.find((c) => c.cluster === "genBasic");
        // biome-ignore lint/suspicious/noExplicitAny: minimal message for the converter under test
        const msg = {data: {deviceMode: 1}, type: "readResponse", cluster: "genBasic", device, endpoint} as any;

        // biome-ignore lint/suspicious/noExplicitAny: converter generics are not relevant here
        const result = (converter as Fz.Converter<any, any, any>).convert(
            definition,
            msg,
            vi.fn(),
            {},
            {device, state: {}, deviceExposesChanged: vi.fn()},
        );

        expect(result).toStrictEqual({device_mode: "single_push_button"});
    });
});
