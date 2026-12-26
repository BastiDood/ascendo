# Case Count

1. **Add distinct Cases before Runs.** Extra Runs only smooth out the noise within each Case. When the report says `needs-cases`, add distinct Cases. When it says `max-runs`, treat `needed` as a prediction.
2. **Count distinct scenarios.** Plan each Role separately. Each Case has equal weight. Six Cases that follow one opening ask about that opening six times. Check that it deserves this share of the mean. Two Cases with the same messages and start state add cost and no information. Merge them. Choose which branches to evaluate before looking at scores. Use Grader enforcement for requirements that every path must meet.
3. **Plan enough Canaries.** A Canary can rule out a loss of 0.1 or more. If every Canary passes every Run on both sides in the First Wave, 12 reach `SUSTAINED` and eight stay `INCONCLUSIVE`.
4. **Check missing outcomes.** A Run that ends with an error counts toward no score. A Case with only errored Runs on one side appears under `excluded`. If errors hide the hardest Cases, report the bias. Use all Attempts to assess reliability when errors count as failures.
5. **State the limits.** Flag changes in settings across Waves and selection among edits. Use the individual scores for diagnosis. A gain on the Cases of the Suite says nothing about inputs that the Suite leaves out.
