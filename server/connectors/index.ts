import { ComprasGovConnector, PncpConnector } from "./publicPortalsConnector.ts";
import { PortalTransparenciaConnector } from "./portalTransparenciaConnector.ts";
import { ReceitaConnector, StatePortalsConnector } from "./registryAndStateConnectors.ts";
import type { ExternalConnectorDescriptor } from "./types.ts";

export const pncpConnector = new PncpConnector();
export const comprasGovConnector = new ComprasGovConnector();
export const receitaConnector = new ReceitaConnector();
export const portalTransparenciaConnector = new PortalTransparenciaConnector();
export const statePortalsConnector = new StatePortalsConnector();

export function listAllExternalConnectors(): ExternalConnectorDescriptor[] {
  return [
    pncpConnector.describe(),
    comprasGovConnector.describe(),
    receitaConnector.describe(),
    portalTransparenciaConnector.describe(),
    statePortalsConnector.describe(),
  ];
}
