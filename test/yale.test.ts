import {describe, expect, it} from "vitest";
import {findByDevice} from "../src/index";
import {mockDevice} from "./utils";

const yaleC4Module = (modelID: string, manufacturerName: string) =>
    mockDevice(
        {
            modelID,
            manufacturerName,
            manufacturerID: 43690,
            powerSource: "Battery",
            endpoints: [
                {ID: 1, inputClusters: ["genBasic", "genAlarms", "genTime", "closuresDoorLock", 64512, "genPowerCfg"]},
                {ID: 196, inputClusters: ["genPowerCfg"]},
            ],
        },
        "EndDevice",
    );

describe("Yale ZYA-C4-MOD-S", () => {
    it("matches a module that reports model ID Cap", async () => {
        const definition = await findByDevice(yaleC4Module("Cap", "Yale"));
        expect(definition.model).toStrictEqual("ZYA-C4-MOD-S");
        expect(definition.vendor).toStrictEqual("Yale");
    });

    it("does not match Cap from another manufacturer", async () => {
        const definition = await findByDevice(yaleC4Module("Cap", "Acme"));
        expect(definition?.model).not.toStrictEqual("ZYA-C4-MOD-S");
    });
});
