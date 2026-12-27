---
name: calle-qr-geofence
description: Docs-only future blueprint for Calle Cafe's deferred 20-minute rotating QR kiosk check-in, live selfie verification, and 15-20m branch GPS geofence using Google Maps. Use only when the user asks to build QR/geofence attendance.
---

# Future QR Kiosk & GPS Geofence Blueprint (Docs-Only)

> **Status**: Deferred — do not implement until explicitly requested by the user.

## Planned Flow
1. **Store Kiosk Screen** displays a signed QR token rotating every **20 minutes** (server-generated with HMAC or nonce stored server-side, tied to `branch` + time window).
2. **Staff Phone** scans the QR code (or opens the link), checks live GPS location, captures a **live selfie** via `CameraCaptureModal`, and submits to an Express server verification endpoint.
3. **Server Validation**:
   - Reject expired, reused, or tampered QR tokens (allow small grace window only if needed for clock skew).
   - Verify employee coordinates against the branch's saved latitude/longitude using Haversine distance.
   - Apply a **15–20 meter base radius + capped GPS accuracy buffer** so indoor drift doesn't cause false rejections while blocking remote punches.
   - Store the selfie in the private `verification_photos` bucket under `${auth.uid()}/` and log the punch with `punched_in_branch`, GPS coordinates, and accuracy.

## Google Maps & Privacy Notes
- Load Google Maps Platform credentials only when this feature is enabled (never hardcode keys).
- Request geolocation only when a staff member actively taps **Scan / Punch In**.
- Keep a Manager-authorized manual fallback/override logged through `hr_approvals` for dead-GPS zones.
