import { useMemo } from 'react';
import { useSchoolSettings } from './useSchoolSettings';
import { getOrgType } from '../utils/orgTypes';

/**
 * The words this organisation uses (Student or Trainee, Class or Cohort, Principal or Director ...).
 * Returns { orgType, label, terms }.
 */
export const useOrgTerms = () => {
  const { settings } = useSchoolSettings();
  return useMemo(() => {
    const t = getOrgType(settings?.orgType);
    return { orgType: t.key, label: t.label, terms: t.terms };
  }, [settings?.orgType]);
};

export default useOrgTerms;
