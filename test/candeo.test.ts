import {describe, expect, it, vi} from "vitest";
import {findByDevice, type Tz} from "../src/index";
import type {KeyValue} from "../src/lib/types";
import {mockDevice} from "./utils";

describe("Candeo C-ZB-SSFS", () => {
    async function setup(message: KeyValue) {
        const device = mockDevice({modelID: "C-ZB-SSFS", manufacturerName: "Candeo", endpoints: [{ID: 1}]});
        const definition = await findByDevice(device);
        const endpoint = device.getEndpoint(1);
        const converter = definition.toZigbee.find((converter) => converter.key.includes("state"));
        const meta: Tz.Meta = {
            device,
            mapped: definition,
            message,
            state: {},
            options: {},
            endpoint_name: undefined,
            publish: () => {},
            deviceExposesChanged: () => {},
        };
        return {endpoint, converter, meta};
    }

    it.each([60, 1800, 3600])("turns on before arming a %i-second shutoff without scaling the device timer", async (seconds) => {
        const {endpoint, converter, meta} = await setup({state: "ON", on_time: seconds});

        await converter.convertSet(endpoint, "state", "ON", meta);

        expect(endpoint.command).toHaveBeenCalledTimes(2);
        expect(endpoint.command).toHaveBeenNthCalledWith(1, "genOnOff", "on", {}, {});
        expect(endpoint.command).toHaveBeenNthCalledWith(2, "genOnOff", "onWithTimedOff", {ctrlbits: 0, ontime: seconds, offwaittime: 0}, {});
    });

    it.each(["ON", "OFF", "TOGGLE"])("preserves ordinary %s commands", async (state) => {
        const {endpoint, converter, meta} = await setup({state});

        await converter.convertSet(endpoint, "state", state, meta);

        expect(endpoint.command).toHaveBeenCalledExactlyOnceWith("genOnOff", state.toLowerCase(), {}, {});
    });

    it("rejects a nonnumeric timer before switching on", async () => {
        const {endpoint, converter, meta} = await setup({state: "ON", on_time: "60"});

        await expect(converter.convertSet(endpoint, "state", "ON", meta)).rejects.toThrow();

        expect(endpoint.command).not.toHaveBeenCalled();
    });

    it("propagates a failed initial ON without sending the timer command", async () => {
        const {endpoint, converter, meta} = await setup({state: "ON", on_time: 60});
        vi.mocked(endpoint.command).mockRejectedValueOnce(new Error("Delivery failed"));

        await expect(converter.convertSet(endpoint, "state", "ON", meta)).rejects.toThrow("Delivery failed");

        expect(endpoint.command).toHaveBeenCalledExactlyOnceWith("genOnOff", "on", {}, {});
    });
});
