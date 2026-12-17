export interface ConnectorJob {
  kind: "render-preview";
  projectName: string;
}

export interface ConnectorResult {
  status: "done";
  picture: string;
}

/**
 * The cloud stand-in for the shop PC. It finishes the same job the Studio
 * Connector accepts. A workstation with Blender replaces this function.
 */
export function runConnectorStub(job: ConnectorJob): ConnectorResult {
  return {
    status: "done",
    picture: job.projectName,
  };
}
