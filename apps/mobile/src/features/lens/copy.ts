import type { Key } from "../../i18n";
import type { ScanErrorCopy } from "../../lib/scanErrors";

type T = (key: Key, vars?: Record<string, string | number>) => string;
/** The scanner's failure wording, built from the i18n dictionary so Arabic follows automatically. */
export const scanErrorCopy = (t: T): ScanErrorCopy => ({
  networkTitle: t("scan.errNetworkTitle"), networkBody: (url) => t("scan.errNetworkBody", { url }),
  timeoutTitle: t("scan.errTimeoutTitle"), timeoutBody: t("scan.errTimeoutBody"),
  tooLargeTitle: t("scan.errTooLargeTitle"), tooLargeBody: t("scan.errTooLargeBody"),
  unsupportedTitle: t("scan.errUnsupportedTitle"), unsupportedBody: t("scan.errUnsupportedBody"),
  unavailableTitle: t("scan.errUnavailableTitle"), unavailableBody: t("scan.errUnavailableBody"),
  rateTitle: t("scan.errRateTitle"), rateBody: t("scan.errRateBody"),
  authTitle: t("scan.errAuthTitle"), authBody: t("scan.errAuthBody"), invalidTitle: t("scan.errInvalidTitle"), invalidBody: t("scan.errInvalidBody"),
  cameraTitle: t("scan.errCameraTitle"), cameraBody: t("scan.errCameraBody"), cameraTimeoutBody: t("scan.errCameraTimeoutBody"),
  unknownTitle: t("scan.errUnknownTitle"), unknownBody: (detail) => t("scan.errUnknownBody", { detail }),
});
