import {describe, expect, test, vi} from "vitest";
import {ColorMode} from "../src/lib/constants";
import * as light from "../src/lib/light";
import {mockDevice} from "./utils";

describe("light.configure", () => {
    test.each([
        ["HS", ColorMode.HS, ["currentHue", "currentSaturation"]],
        ["XY", ColorMode.XY, ["currentX", "currentY"]],
        ["ColorTemp", ColorMode.ColorTemp, ["colorTemperature"]],
    ])("reads colorMode and matching %s color attributes", async (_name, colorMode, expectedAttributes) => {
        const device = mockDevice({
            modelID: "ORMANAS LED Strip",
            endpoints: [{ID: 1, inputClusters: ["genOnOff", "genLevelCtrl", "lightingColorCtrl"]}],
        });
        const endpoint = device.getEndpoint(1);
        vi.mocked(endpoint.read).mockImplementation((_cluster, attributes) => {
            if ((attributes as string[]).includes("colorMode")) {
                return Promise.resolve({colorMode});
            }
            return Promise.resolve({});
        });

        await light.configure(device, mockDevice({modelID: "Coordinator", endpoints: [{ID: 1}]}).getEndpoint(1), true);

        expect(endpoint.read).toHaveBeenNthCalledWith(1, "lightingColorCtrl", ["colorCapabilities"]);
        expect(endpoint.read).toHaveBeenNthCalledWith(2, "lightingColorCtrl", ["colorTempPhysicalMin", "colorTempPhysicalMax"]);
        expect(endpoint.read).toHaveBeenNthCalledWith(3, "lightingColorCtrl", ["colorMode"]);
        expect(endpoint.read).toHaveBeenNthCalledWith(4, "lightingColorCtrl", expectedAttributes);
    });

    test("still reads color state when colorCapabilities or colorTempMinMax read fails", async () => {
        const device = mockDevice({
            modelID: "ColorLight",
            endpoints: [{ID: 1, inputClusters: ["genOnOff", "genLevelCtrl", "lightingColorCtrl"]}],
        });
        const endpoint = device.getEndpoint(1);
        vi.mocked(endpoint.read).mockImplementation((_cluster, attributes) => {
            if ((attributes as string[]).includes("colorTempPhysicalMin")) {
                return Promise.reject(new Error("UNSUPPORTED_ATTRIBUTE"));
            }
            if ((attributes as string[]).includes("colorMode")) {
                return Promise.resolve({colorMode: ColorMode.XY});
            }
            return Promise.resolve({});
        });

        await light.configure(device, mockDevice({modelID: "Coordinator", endpoints: [{ID: 1}]}).getEndpoint(1), true);

        expect(endpoint.read).toHaveBeenCalledWith("lightingColorCtrl", ["colorMode"]);
        expect(endpoint.read).toHaveBeenCalledWith("lightingColorCtrl", ["currentX", "currentY"]);
    });

    test("does not throw when reading colorMode fails", async () => {
        const device = mockDevice({
            modelID: "QuirkyColorLight",
            endpoints: [{ID: 1, inputClusters: ["genOnOff", "genLevelCtrl", "lightingColorCtrl"]}],
        });
        const endpoint = device.getEndpoint(1);
        vi.mocked(endpoint.read).mockImplementation((_cluster, attributes) => {
            if ((attributes as string[]).includes("colorMode")) {
                return Promise.reject(new Error("UNSUPPORTED_ATTRIBUTE"));
            }
            return Promise.resolve({});
        });

        await expect(
            light.configure(device, mockDevice({modelID: "Coordinator", endpoints: [{ID: 1}]}).getEndpoint(1), true),
        ).resolves.toBeUndefined();
    });
});
