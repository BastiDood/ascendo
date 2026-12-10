# Case Count

1. **Add Cases before Runs.** Extra Runs only smooth out the noise within each Case. The differences between Cases shrink only as you add Cases. When the report says `needs-cases`, write new ones. Raising `maxRuns` will not help. When it says `max-runs`, `needed` tells you how many Runs per Case would suffice.
2. **Count distinct scenarios.** Variants of one scenario tend to pass or fail together. Cases that continue the same Turn of a Conversation share one recording. Both count for less than distinct Cases. Make each variant test a different decision, not just different rows. Use a Conversation only when the earlier messages matter to the question. A Case with its own World is cheaper and gives an independent sample.
3. **Plan enough Canaries.** A Canary can only show that your plugin costs less than 0.1 of the score. If every Canary passes every Run on both sides, 12 Canaries reach `SUSTAINED` and 8 stay `INCONCLUSIVE`. Every Role needs at least two Cases.
4. **Keep Runs from erroring.** A Run that ends with an error counts toward no score. A Case with no finished Run on one side is ignored by the Verdict and shows up under `excluded`.
