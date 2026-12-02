# Workflow

```mermaid
flowchart TD
  agentClick[AgentClickToCall] --> formatNum[FormatNumber]
  formatNum --> intlCheck{International00}
  intlCheck -->|needs confirm| askFirst[AskBeforeDial]
  intlCheck -->|local or confirmed| huntSim[HuntPrimarySim]
  askFirst --> huntSim
  huntSim --> lineFree{LineFree}
  lineFree -->|none| linesFull[ShowLinesFull]
  lineFree -->|slot| writeCall[WriteCallRow]
  writeCall --> amiGo[AmiOriginate]
  amiGo --> trunk{TrunkMode}
  trunk -->|simulate| simTrunk[SimulateTrunk]
  trunk -->|gateway| gsmTrunk[GatewayTrunk]
  simTrunk --> agentPhone[BrowserPhone]
  gsmTrunk --> agentPhone
  inboundCall[InboundFromSim] --> sameQueue[QueueRingall]
  sameQueue --> agentPhone
  agentPhone --> screenPop[LookupCustomer]
  screenPop --> callScreen[CallScreen]
  callScreen --> hangUp[HangUp]
  hangUp --> freeChan[FreeChannel]
```

The agent click and an inbound SIM both end at the same browser phone and the same call screen. Trunk mode changes only the dial target.
