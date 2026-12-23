import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.121.0';

const supabaseUrl = 'https://asjvacbdgtnquhrcquaf.supabase.co';
const supabaseKey = 'sb_publishable_w3ESlyfKIqfrQqfK_7Osrg_Rarnlta1';

export const supabase = createClient(supabaseUrl, supabaseKey);
