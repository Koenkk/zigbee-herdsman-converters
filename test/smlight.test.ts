import {describe, expect, it} from "vitest";
import {findByDevice} from "../src/index";
import type {Definition, Expose, Zh} from "../src/lib/types";
import {mockDevice} from "./utils";

function mockRouter(inputClusters: string[]): Zh.Device {
    return mockDevice(
        {
            modelID: "SLZB-06P10",
            manufacturerName: "SMLIGHT",
            endpoints: [{ID: 8, inputClusters, outputClusters: ["genBasic"]}],
        },
        "Router",
    );
}

function exposes(definition: Definition, device: Zh.Device): Expose[] {
    return typeof definition.exposes === "function" ? definition.exposes(device, {}) : (definition.exposes ?? []);
}

function hasSwitch(exposeList: Expose[]): boolean {
    return exposeList.some((expose) => expose.type === "switch" && expose.features?.some((feature) => feature.property === "state"));
}

describe("SMLIGHT SLZB-06P10 router", () => {
    it("configures without genOnOff input cluster and hides the switch", async () => {
        // Router firmware 20250325 advertises genBasic and identify only.
        const device = mockRouter(["genBasic", "genIdentify"]);
        const definition = await findByDevice(device);
        expect(definition.model).toBe("SLZB-06p10");

        expect(hasSwitch(exposes(definition, device))).toBe(false);

        const coordinatorEndpoint = mockDevice({modelID: "coordinator", endpoints: [{ID: 1}]}).getEndpoint(1);
        await expect(definition.configure?.(device, coordinatorEndpoint, definition)).resolves.toBeUndefined();
    });

    it("exposes and configures the switch when genOnOff is present", async () => {
        const device = mockRouter(["genBasic", "genIdentify", "genOnOff"]);
        const definition = await findByDevice(device);

        expect(hasSwitch(exposes(definition, device))).toBe(true);

        const coordinatorEndpoint = mockDevice({modelID: "coordinator", endpoints: [{ID: 1}]}).getEndpoint(1);
        await expect(definition.configure?.(device, coordinatorEndpoint, definition)).resolves.toBeUndefined();
        expect(device.getEndpoint(8).configureReporting).toHaveBeenCalled();
    });
});
