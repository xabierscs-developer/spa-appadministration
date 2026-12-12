/* eslint-disable @typescript-eslint/no-unused-vars */
import "react";

declare module "react" {
  interface HTMLAttributes<T> {
    popover?: "auto" | "manual" | "hint" | "";
    popovertarget?: string;
    popovertargetaction?: "show" | "hide" | "toggle";
    interestfor?: string;
    inert?: "";
    closedby?: "any" | "closerequest" | "none";
  }
  interface ButtonHTMLAttributes<T> {
    popovertarget?: string;
    popovertargetaction?: "show" | "hide" | "toggle";
    interestfor?: string;
    command?: string;
    commandfor?: string;
  }
}
