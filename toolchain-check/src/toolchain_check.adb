--  Milestone 2 of the GHDL to WebAssembly port: toolchain check.
--  Usage: toolchain_check CASE   (no argument lists the cases)
with Ada.Command_Line; use Ada.Command_Line;
with Ada.Exceptions;   use Ada.Exceptions;
with Ada.Text_IO;      use Ada.Text_IO;
with TC_Except;
with TC_Files;
with TC_Misc;
with TC_Report;
with TC_Sjlj;
with TC_Variant;

procedure Toolchain_Check is
   type Case_Proc is access procedure;
   type Case_Entry is record
      Name : access constant String;
      Proc : Case_Proc;
   end record;

   N01 : aliased constant String := "exc_frames";
   N02 : aliased constant String := "exc_builtin";
   N03 : aliased constant String := "sjlj_basic";
   N04 : aliased constant String := "sjlj_handlers";
   N05 : aliased constant String := "sjlj_exc_through";
   N06 : aliased constant String := "sjlj_ghdl_decl";
   N07 : aliased constant String := "variant";
   N08 : aliased constant String := "files_textio";
   N09 : aliased constant String := "files_oslib";
   N10 : aliased constant String := "files_cstdio";
   N11 : aliased constant String := "files_host";
   N12 : aliased constant String := "misc_images";
   N13 : aliased constant String := "misc_calendar";
   N14 : aliased constant String := "misc_exit_status";
   N15 : aliased constant String := "misc_sig_mismatch";

   Cases : constant array (Positive range <>) of Case_Entry :=
     ((N01'Access, TC_Except.Frames'Access),
      (N02'Access, TC_Except.Builtin'Access),
      (N03'Access, TC_Sjlj.Basic'Access),
      (N04'Access, TC_Sjlj.Handlers'Access),
      (N05'Access, TC_Sjlj.Exc_Through'Access),
      (N06'Access, TC_Sjlj.Ghdl_Decl'Access),
      (N07'Access, TC_Variant.Run'Access),
      (N08'Access, TC_Files.Text_IO_Case'Access),
      (N09'Access, TC_Files.OS_Lib_Case'Access),
      (N10'Access, TC_Files.C_Stdio_Case'Access),
      (N11'Access, TC_Files.Host_Case'Access),
      (N12'Access, TC_Misc.Images'Access),
      (N13'Access, TC_Misc.Calendar'Access),
      (N14'Access, TC_Misc.Exit_Status'Access),
      (N15'Access, TC_Misc.Sig_Mismatch'Access));
begin
   if Argument_Count /= 1 then
      for C of Cases loop
         Put_Line (C.Name.all);
      end loop;
      return;
   end if;

   for C of Cases loop
      if C.Name.all = Argument (1) then
         begin
            C.Proc.all;
         exception
            when E : others =>
               TC_Report.Check
                 (False, "unexpected exception: " & Exception_Information (E));
         end;
         if TC_Report.Failures = 0 then
            Put_Line ("PASS " & C.Name.all);
         else
            Put_Line ("FAIL " & C.Name.all);
            Set_Exit_Status (Failure);
         end if;
         return;
      end if;
   end loop;

   Put_Line ("unknown case: " & Argument (1));
   Set_Exit_Status (2);
end Toolchain_Check;
