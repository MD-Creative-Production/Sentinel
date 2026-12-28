import { validContractId } from "../lib/core.mjs";
export default function handler(req,res) {
  res.setHeader("Content-Type","application/json; charset=utf-8");
  res.setHeader("Cache-Control","no-store");
  if (req.method !== "GET") { res.statusCode=405; res.end(JSON.stringify({error:"Method not allowed."})); return; }
  const contract = process.env.WATCHTOWER_DEMO_CONTRACT ?? "";
  res.end(JSON.stringify({ demoContract: validContractId(contract) ? contract : null }));
}
