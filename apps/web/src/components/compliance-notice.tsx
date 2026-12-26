import {
  NOT_A_SPORTSBOOK_DISCLAIMER,
  RESPONSIBLE_GAMING_PHONE,
} from "@/lib/compliance";

export const ComplianceNotice = ({
  className = "text-xs leading-5 text-zinc-500",
}: {
  className?: string;
}) => (
  <p className={className}>
    {NOT_A_SPORTSBOOK_DISCLAIMER} If you or someone you know has a gambling
    problem, call{" "}
    <a
      className="underline underline-offset-2 hover:text-zinc-300"
      href={`tel:${RESPONSIBLE_GAMING_PHONE}`}
    >
      1-800-GAMBLER
    </a>
    .
  </p>
);
