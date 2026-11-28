import { randomMeetingCode } from '../shared/common.js';

/** Opens a brand-new meeting room. */
export function startMeeting() {
  location.href = `/meet/${randomMeetingCode()}`;
}
