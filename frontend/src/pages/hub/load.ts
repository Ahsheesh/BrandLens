// The hub's small reads. Each may be missing (a business nobody has set up, an older server): then the
// card simply says less, and the hub still opens.
import { getFacts, getSchedule, listAccounts } from "../../api/client";
import type { AccountStatus, BrandFacts, Schedule } from "../../api/types";

const none = () => null;
export const getFactsSafe = (brandKey: string): Promise<BrandFacts | null> => getFacts(brandKey).catch(none);
export const getAccountsSafe = (brandKey: string): Promise<AccountStatus[] | null> => listAccounts(brandKey).catch(none);
export const getScheduleSafe = (brandKey: string): Promise<Schedule | null> => getSchedule(brandKey).catch(none);
