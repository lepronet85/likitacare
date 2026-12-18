-- Track simulator runs: the simulator resets `sequence` to 1 when it restarts.
-- Duplicate protection becomes (device_id, stream_epoch, sequence) so new runs
-- are stored while redeliveries within the same run stay idempotent.

ALTER TABLE "monitors" ADD COLUMN "stream_epoch" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "measurements" ADD COLUMN "stream_epoch" INTEGER NOT NULL DEFAULT 0;

DROP INDEX "measurements_device_id_sequence_key";
CREATE UNIQUE INDEX "measurements_device_id_stream_epoch_sequence_key" ON "measurements"("device_id", "stream_epoch", "sequence");
