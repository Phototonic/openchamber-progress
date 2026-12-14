## REMOVED Requirements

### Requirement: Network-free retained compatibility route

**Reason**: The guaranteed transition release has passed. Supported guests use host updates and do not consume the compatibility reply.

**Migration**: Confirm supported callers before removal. Remount outdated frames and use the host's update controls; there is no replacement extension endpoint. Existing reports and preferences need no migration.

## ADDED Requirements

### Requirement: Retired update URL has no service behaviour

The service SHALL treat the retired update URL as an unknown route once no supported guest uses it. It MUST NOT perform a version lookup, provide candidate information or mutate progress data. Protocol and schema stay at 2.

#### Scenario: Former compatibility request
- **WHEN** a caller sends an authenticated GET to `/v1/extension-update` after retirement
- **THEN** the service returns the normal no-store not-found response, not a successful update reply, without external traffic or persistent effects
- **AND** requests without authorization still follow normal authentication rules

#### Scenario: Supported guests
- **WHEN** the rail, board or Work Status starts or refreshes against an older or current service
- **THEN** the guest makes no update request and shows no extension-owned update notice
