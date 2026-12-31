# Vibhu-Oska — Worker Scaling & Eval Log

Working scratchpad synced directly to **Vibhu-Oska**.

## Current Baseline (Worker A — 17.1M)

- Throughput: ~142 tok/s readable English output
- General QA pass rate: `37.14%`
- Repetition loop rate: `61.25%` of evaluation prompts (stops cleanly `31.25%`)
- Pending capabilities: tool calling, coding, safety refusal, Hindi/Sanskrit (`0%` until Workers B–D + DPO/RAG land)

## Next Experiments

- [ ] Run repetition-penalty sweep on clean eval prompts
- [ ] Benchmark PrivateVault RAG grounding latency end-to-end
- [ ] Export tables into the Vibhu-Oska Research Paper section
