import { createTechSpecsClient, loadTechSpecsEnv } from "./techspecs.mjs";

loadTechSpecsEnv();
try {
  // One search call per run. No catalog downloads or stored provider responses.
  const result = await createTechSpecsClient().search({
    query: process.argv[2] || "MacBook Air",
    category: process.argv[3] || "Laptops",
    size: 10,
  });
  console.log(
    "TechSpecs search succeeded. Authentication and JSON response verified.",
  );
  console.log(`Response sections: ${Object.keys(result).join(", ")}`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
