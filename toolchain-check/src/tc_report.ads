package TC_Report is
   procedure Check (Cond : Boolean; What : String);
   procedure Info (What : String);
   function Failures return Natural;
end TC_Report;
