import { createFileRoute } from "@tanstack/react-router";
import { QrBridgeScreen } from "@/screens/qr-bridge";

export const Route = createFileRoute("/qr-bridge")({
  component: QrBridgeScreen,
});
