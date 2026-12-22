library ieee;
use ieee.std_logic_1164.all;

entity wide is
  port (clk : in std_logic;
        k1 : out std_logic_vector(39 downto 0);
        k2 : out std_logic_vector(3 downto 0));
  attribute loc : string;
  attribute loc of clk : signal is "P12";
  attribute init : std_logic_vector;
  attribute init of k2 : signal is "01ZX10";
  attribute weight : integer;
  attribute weight of k1 : signal is -42;
end entity;

architecture rtl of wide is
begin
  k1 <= x"A512345678";
  k2 <= "01ZX";
end architecture;
