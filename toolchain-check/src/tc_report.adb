with Ada.Text_IO;

package body TC_Report is
   Count : Natural := 0;

   procedure Check (Cond : Boolean; What : String) is
   begin
      if Cond then
         Ada.Text_IO.Put_Line ("  ok      " & What);
      else
         Count := Count + 1;
         Ada.Text_IO.Put_Line ("  NOT OK  " & What);
      end if;
   end Check;

   procedure Info (What : String) is
   begin
      Ada.Text_IO.Put_Line ("  info    " & What);
   end Info;

   function Failures return Natural is (Count);
end TC_Report;
