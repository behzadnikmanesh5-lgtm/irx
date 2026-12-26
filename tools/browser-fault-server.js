/* IRX — the server process the browser test starts, with one controlled fault:
   while the file named by IRX_COST_FAULT_FILE exists, reading a cost file throws for
   the deal named by IRX_COST_FAULT_DEAL (or for every deal when it is empty). The
   browser test uses it to prove the commission-truth panel and the invoice prefill
   show the degraded state and return to normal once the fault is removed. Nothing
   else differs from server/index.js, and without the flag file no fault occurs. */
const fs = require("fs");
const costs = require("../server/costs.js");
const original = costs.read;
costs.read = async function (input) {
  const file = process.env.IRX_COST_FAULT_FILE || "";
  const only = String(process.env.IRX_COST_FAULT_DEAL || "");
  const deal = input && input.deal && String(input.deal.id || "");
  if (file && fs.existsSync(file) && (!only || only === deal)) {
    throw new Error("simulated cost read failure");
  }
  return original.call(costs, input);
};
require("../server/index.js");
