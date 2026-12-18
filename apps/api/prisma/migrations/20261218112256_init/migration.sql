-- CreateEnum
CREATE TYPE "AlertType" AS ENUM ('threshold', 'technical');

-- CreateEnum
CREATE TYPE "AlertSeverity" AS ENUM ('critical', 'warning');

-- CreateEnum
CREATE TYPE "AlertParameter" AS ENUM ('spo2', 'temperature');

-- CreateEnum
CREATE TYPE "AlertOperator" AS ENUM ('lt', 'gt');

-- CreateTable
CREATE TABLE "monitors" (
    "device_id" TEXT NOT NULL,
    "patient_id" TEXT NOT NULL,
    "scenario" TEXT,
    "running" BOOLEAN NOT NULL DEFAULT true,
    "spo2_enabled" BOOLEAN NOT NULL DEFAULT true,
    "temperature_enabled" BOOLEAN NOT NULL DEFAULT true,
    "last_sequence" INTEGER,
    "last_received_at" TIMESTAMPTZ(3),
    "last_measurement_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "monitors_pkey" PRIMARY KEY ("device_id")
);

-- CreateTable
CREATE TABLE "measurements" (
    "id" BIGSERIAL NOT NULL,
    "device_id" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "timestamp" TIMESTAMPTZ(3) NOT NULL,
    "scenario" TEXT,
    "spo2" DOUBLE PRECISION,
    "temperature" DOUBLE PRECISION,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "measurements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alarms" (
    "alert_id" TEXT NOT NULL,
    "device_id" TEXT NOT NULL,
    "patient_id" TEXT NOT NULL,
    "type" "AlertType" NOT NULL,
    "severity" "AlertSeverity" NOT NULL,
    "parameter" "AlertParameter" NOT NULL,
    "operator" "AlertOperator",
    "threshold" DOUBLE PRECISION,
    "message" TEXT NOT NULL,
    "raised_at" TIMESTAMPTZ(3) NOT NULL,
    "raised_value" DOUBLE PRECISION,
    "cleared_at" TIMESTAMPTZ(3),
    "cleared_value" DOUBLE PRECISION,
    "last_event_at" TIMESTAMPTZ(3) NOT NULL,
    "acknowledged_at" TIMESTAMPTZ(3),
    "acknowledged_by" TEXT,
    "acknowledge_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "alarms_pkey" PRIMARY KEY ("alert_id")
);

-- CreateTable
CREATE TABLE "thresholds" (
    "id" TEXT NOT NULL,
    "device_id" TEXT NOT NULL,
    "parameter" "AlertParameter" NOT NULL,
    "operator" "AlertOperator" NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "thresholds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "command_logs" (
    "id" TEXT NOT NULL,
    "device_id" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "published_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "command_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "event_logs" (
    "id" BIGSERIAL NOT NULL,
    "device_id" TEXT NOT NULL,
    "timestamp" TIMESTAMPTZ(3) NOT NULL,
    "kind" TEXT NOT NULL,
    "payload" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "event_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "measurements_device_id_timestamp_idx" ON "measurements"("device_id", "timestamp");

-- CreateIndex
CREATE UNIQUE INDEX "measurements_device_id_sequence_key" ON "measurements"("device_id", "sequence");

-- CreateIndex
CREATE INDEX "alarms_device_id_raised_at_idx" ON "alarms"("device_id", "raised_at");

-- CreateIndex
CREATE INDEX "alarms_cleared_at_idx" ON "alarms"("cleared_at");

-- CreateIndex
CREATE UNIQUE INDEX "thresholds_device_id_parameter_operator_key" ON "thresholds"("device_id", "parameter", "operator");

-- CreateIndex
CREATE INDEX "command_logs_device_id_published_at_idx" ON "command_logs"("device_id", "published_at");

-- CreateIndex
CREATE INDEX "event_logs_device_id_timestamp_idx" ON "event_logs"("device_id", "timestamp");

-- AddForeignKey
ALTER TABLE "measurements" ADD CONSTRAINT "measurements_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "monitors"("device_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alarms" ADD CONSTRAINT "alarms_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "monitors"("device_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "thresholds" ADD CONSTRAINT "thresholds_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "monitors"("device_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_logs" ADD CONSTRAINT "event_logs_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "monitors"("device_id") ON DELETE CASCADE ON UPDATE CASCADE;
