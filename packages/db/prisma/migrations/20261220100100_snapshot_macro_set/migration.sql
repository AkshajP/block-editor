-- AlterTable
ALTER TABLE "snapshots" ADD COLUMN     "macro_set" TEXT[] DEFAULT ARRAY[]::TEXT[];
