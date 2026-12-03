## Why

The phone workspace already clears the device’s top inset above its tab strip. The embedded panel also reserves the host inset, pushing its controls and dependency map down.

## What Changes

Use ordinary panel padding below the phone workspace tabs while respecting the guest viewport’s own safe area. Compare the same active plan on a 390 px viewport with and without an outer top inset.

## Impact

Changes phone panel presentation and its rendered regression coverage. Host permissions, storage and protocol are unaffected.
